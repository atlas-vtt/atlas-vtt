import type * as CryptoModule from 'node:crypto';
import { normalizePath, type App, type TAbstractFile, type TFile } from 'obsidian';
import { safeNoteName, withoutExtension } from '../scanJob/noteNames';
import { sha256Hex } from './pdfLocator';
import { diskPathOf, nodeFs } from './vaultDisk';

/**
 * A PDF from outside the vault kept in it: copied in parts, so a large one is never held in memory whole, through a
 * hidden file in the folder that is renamed once it is whole. A copy that fails, or is cut off by the app closing,
 * leaves no file the vault shows; the next copy into the folder takes away what such a copy left.
 */

/** The ending of a copy under way; Obsidian shows no file whose name starts with a dot. */
const UNDER_WAY = '.atlas-adding';
/** A copy reads and writes this much at a time. */
const PART_BYTES = 1024 * 1024;
/** The longest Obsidian takes to tell of a file a copy made, before the copy counts as failed. */
const SHOWN_WITHIN_MS = 10_000;

function nodeCrypto(): typeof CryptoModule | null {
  if (typeof process === 'undefined' || typeof process.getBuiltinModule !== 'function') return null;
  return process.getBuiltinModule('node:crypto') ?? null;
}

/** The vault's PDF a copy came to. */
export interface KeptPdf {
  readonly file: TFile;
  /** Takes away the copy, of an add that failed; nothing where the PDF was in the vault already. */
  readonly drop: () => Promise<void>;
}

/**
 * `name` in `folder`, numbered as Obsidian numbers a name that is taken ("Book 1.pdf"), compared without case; as Obsidian
 * lists the file (`normalizePath`, which composes every character a Mac may hand in decomposed).
 */
export function freePdfPath(folder: string, fileName: string, taken: (path: string) => boolean): string {
  const base = safeNoteName(withoutExtension(fileName), 'Book');
  for (let count = 0; ; count++) {
    const path = normalizePath(`${folder}/${count === 0 ? base : `${base} ${count}`}.pdf`);
    if (!taken(path)) return path;
  }
}

/** Resolves with the vault's file at `path` once Obsidian shows it; rejects where it does not within `SHOWN_WITHIN_MS`. */
function shown(app: App, path: string): Promise<TFile> {
  const now = app.vault.getFileByPath(path);
  if (now) return Promise.resolve(now);
  return new Promise((resolve, reject) => {
    const created = (file: TAbstractFile): void => {
      const made = app.vault.getFileByPath(file.path);
      if (file.path !== path || !made) return;
      done();
      resolve(made);
    };
    const ref = app.vault.on('create', created);
    const timer = window.setTimeout(() => {
      done();
      reject(new Error(`${path} was copied, and Obsidian did not show it.`));
    }, SHOWN_WITHIN_MS);
    const done = (): void => {
      window.clearTimeout(timer);
      app.vault.offref(ref);
    };
  });
}

async function ensureFolder(app: App, folder: string): Promise<void> {
  const parts = folder.split('/');
  for (let depth = 1; depth <= parts.length; depth++) {
    const path = parts.slice(0, depth).join('/');
    if (!app.vault.getAbstractFileByPath(path)) await app.vault.createFolder(path);
  }
}

/**
 * Copies `file` into the vault's `folder` under a free name, telling `copied` how many of its bytes are in. Where its
 * hash is that of a PDF the vault holds already (`held`), nothing is kept and that PDF's file is the answer.
 */
export async function copyIntoVault(app: App, file: File, folder: string, copied: (bytes: number) => void, held: (sha256: string) => TFile | null): Promise<KeptPdf> {
  const made = (kept: TFile): KeptPdf => ({ file: kept, drop: () => app.fileManager.trashFile(kept) });
  const there = (kept: TFile): KeptPdf => ({ file: kept, drop: () => Promise.resolve() });
  await ensureFolder(app, folder);
  const fs = nodeFs();
  const crypto = nodeCrypto();
  const dir = diskPathOf(app, folder);
  const taken = (path: string): boolean => app.vault.getAbstractFileByPath(path) !== null || (fs !== null && dir !== null && fs.existsSync(`${dir}${path.slice(path.lastIndexOf('/'))}`));
  if (!fs || !crypto || !dir) {
    const data = await file.arrayBuffer();
    copied(data.byteLength);
    const found = held(await sha256Hex(data));
    return found ? there(found) : made(await app.vault.createBinary(freePdfPath(folder, file.name, taken), data));
  }
  for (const name of fs.readdirSync(dir)) if (name.endsWith(UNDER_WAY)) fs.rmSync(`${dir}/${name}`, { force: true });
  const part = `${dir}/.${Date.now().toString(36)}${UNDER_WAY}`;
  const hash = crypto.createHash('sha256');
  const out = fs.openSync(part, 'wx');
  try {
    for (let start = 0; start < file.size; start += PART_BYTES) {
      const bytes = new Uint8Array(await file.slice(start, start + PART_BYTES).arrayBuffer());
      for (let at = 0; at < bytes.byteLength;) at += fs.writeSync(out, bytes, at);
      hash.update(bytes);
      copied(start + bytes.byteLength);
    }
    fs.closeSync(out);
    const sha256 = hash.digest('hex');
    const found = held(sha256);
    if (found) {
      fs.rmSync(part, { force: true });
      return there(found);
    }
    const path = freePdfPath(folder, file.name, taken);
    const copy = `${dir}${path.slice(path.lastIndexOf('/'))}`;
    fs.renameSync(part, copy);
    try {
      return made(await shown(app, path));
    } catch (error: unknown) {
      fs.rmSync(copy, { force: true });
      throw error;
    }
  } catch (error: unknown) {
    try {
      fs.closeSync(out);
    } catch {
      // Closed already, once the copy was whole.
    }
    fs.rmSync(part, { force: true });
    throw error;
  }
}
