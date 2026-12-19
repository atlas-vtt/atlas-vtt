import type * as CryptoModule from 'node:crypto';
import type * as FsModule from 'node:fs';
import type { App } from 'obsidian';
import { sha256Hex } from './pdfLocator';

/** Node's file access in Obsidian's desktop app, which reads and writes a large file in parts; `null` where there is none. */
export function nodeFs(): typeof FsModule | null {
  if (typeof process === 'undefined' || typeof process.getBuiltinModule !== 'function') return null;
  return process.getBuiltinModule('node:fs') ?? null;
}

function nodeCrypto(): typeof CryptoModule | null {
  if (typeof process === 'undefined' || typeof process.getBuiltinModule !== 'function') return null;
  return process.getBuiltinModule('node:crypto') ?? null;
}

/** Where the vault's `path` lies on disk; `null` where the vault is no folder on disk. */
export function diskPathOf(app: App, path: string): string | null {
  const adapter = app.vault.adapter as unknown;
  if (adapter && typeof adapter === 'object' && 'getFullPath' in adapter && 'getBasePath' in adapter && typeof adapter.getFullPath === 'function') {
    const full = Reflect.apply(adapter.getFullPath, adapter, [path]) as unknown;
    if (typeof full === 'string' && full.length > 0) return full;
  }
  return null;
}

/** The SHA-256 of the vault file at `path`, read from disk in parts where it can be, else whole; `null` where it cannot be read. */
export async function vaultFileSha256(app: App, path: string): Promise<string | null> {
  const fs = nodeFs();
  const crypto = nodeCrypto();
  const full = diskPathOf(app, path);
  try {
    if (fs && crypto && full) {
      const hash = crypto.createHash('sha256');
      for await (const chunk of fs.createReadStream(full)) hash.update(chunk as Uint8Array);
      return hash.digest('hex');
    }
    const file = app.vault.getFileByPath(path);
    return file ? await sha256Hex(await app.vault.readBinary(file)) : null;
  } catch {
    return null;
  }
}
