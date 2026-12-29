import type { App, TFile } from 'obsidian';
import { syncFilesOf } from '../platform/syncFiles';
import { hashText } from '../utils/hashing';
import { deviceId } from './deviceId';

/**
 * Keeps a JSON file of the vault whole when Obsidian crashes or is killed while it writes it. Obsidian writes a file in
 * place: it is emptied and then filled, so a stop in between leaves it empty or cut. `writeWhole` (`wholeFiles.ts`)
 * replaces the file instead, which the vault takes for a deletion: it closes the views open on it and tells sync tools
 * the file is gone. So a copy of the text is written to Atlas's hidden data folder right before, and goes once the file
 * is written; a copy still there at the next start is of a write that was stopped, and a file left cut gets its text from it.
 *
 * The copy is written inside `vault.process`, in one go with the decision what to write. Obsidian runs its file
 * operations one after the other, so no other write, rename or deletion comes between, and the copy is always of the
 * very text the file gets. That takes a write that does not wait, which only the desktop app has: on a phone or tablet
 * files are written without a copy. A power cut may take file and copy both, as neither is sure to be on the disk yet.
 */
const KEPT_FOLDER = 'atlas-vtt/.atlas-data/unfinished-writes';
const COPY_NAME = /\/([0-9a-z]+)\.(\d+)\.txt$/;
/** How long a copy waits for a file that is not there: deleted, or out of reach for now, which no adapter tells apart. */
const MISSING_MS = 30 * 24 * 60 * 60 * 1000;

/** A folder of the device, so a synced data folder mends no other device's files. */
const folderOf = (app: App): string => `${KEPT_FOLDER}/${deviceId(app)}`;

/** Rises with every copy, also where the clock is set back: of two copies for one file it tells the later one. */
let lastStamp = 0;
const nextStamp = (): number => (lastStamp = Math.max(Date.now(), lastStamp + 1));

const isNote = (path: string): boolean => path.toLowerCase().endsWith('.md');

const isDiskFull = (error: unknown): boolean => error instanceof Error && 'code' in error && (error.code === 'ENOSPC' || error.code === 'EDQUOT');

/** Writes the copy of `text` for the file at `path` and answers how to remove it; null where files are written without one. */
function keep(app: App, path: string, text: string): (() => void) | null {
  const files = isNote(path) ? null : syncFilesOf(app.vault.adapter);
  if (!files) return null;
  const kept = `${folderOf(app)}/${hashText(path)}.${nextStamp()}.txt`;
  try {
    files.write(kept, `${JSON.stringify(path)}\n${text}`);
  } catch (error) {
    files.remove(kept);
    // Where the copy finds no room the file would not either, once it is emptied. For any other reason it is written as ever.
    if (isDiskFull(error)) throw error;
    console.error(`[Atlas] ${path} is written without a copy`, error);
    return null;
  }
  return () => files.remove(kept);
}

/** Whether `current` is what a stopped write of `text` leaves: nothing, zeros, or its beginning. Anything else is someone's, however broken. */
function isCutFrom(current: string, text: string): boolean {
  const left = current.replace(/[\0\uFFFD]+$/, '');
  return left.trim() === '' || (current !== text && text.startsWith(left));
}

/** Gives the file `healed` where a write of `text` left it cut, in one step no other write comes between. Rejects for a file that is not there. */
async function mend({ vault: { adapter } }: App, path: string, text: string, healed = text): Promise<void> {
  await adapter.process(path, (current) => (isCutFrom(current, text) ? healed : current));
}

/**
 * `vault.process` for a JSON file, kept whole. A write that fails leaves the file as it was. A note is written as ever:
 * nothing could tell whether its text was cut.
 */
export async function processKept(app: App, file: TFile, change: (text: string) => string): Promise<string> {
  // The path Obsidian writes to, also where the file is renamed before its turn comes.
  const { path } = file;
  const write = { before: '', planned: '', letGo: null as (() => void) | null };
  try {
    return await app.vault.process(file, (current) => {
      write.before = current;
      write.planned = change(current);
      if (write.planned !== current) write.letGo = keep(app, path, write.planned);
      return write.planned;
    });
  } catch (error) {
    if (write.letGo) await mend(app, path, write.planned, write.before).catch((failed: unknown) => {
      write.letGo = null;
      console.error(`[Atlas] ${path} may be cut; its text is kept for the next start`, failed);
    });
    throw error;
  } finally {
    write.letGo?.();
  }
}

/** `vault.create` for a JSON file, kept whole. */
export async function createKept(app: App, path: string, text: string): Promise<TFile> {
  // A path that is taken is refused, and the file there is not this one's to finish.
  const letGo = app.vault.getAbstractFileByPath(path) ? null : keep(app, path, text);
  try {
    return await app.vault.create(path, text);
  } finally {
    letGo?.();
  }
}

interface Copy {
  readonly kept: string;
  /** The hash of its file's path. */
  readonly of: string;
  readonly stamp: number;
}

/** The path and text a copy holds; null for one that was itself cut, and so stopped before its file was touched. */
function readCopy(copy: string, of: string): { path: string; text: string } | null {
  const end = copy.indexOf('\n');
  const text = copy.slice(end + 1);
  try {
    const path: unknown = JSON.parse(copy.slice(0, Math.max(0, end)));
    JSON.parse(text);
    return typeof path === 'string' && hashText(path) === of ? { path, text } : null;
  } catch {
    return null;
  }
}

/** Finishes the write the copy was made for, where it was stopped, and removes the copy; it stays while its file is out of reach. */
async function finishWrite(app: App, { kept, of, stamp }: Copy): Promise<void> {
  const { adapter } = app.vault;
  const copy = readCopy(await adapter.read(kept), of);
  if (copy && (await adapter.exists(copy.path))) await mend(app, copy.path, copy.text);
  // Either way: a clock set back makes an old copy look younger than new.
  else if (copy && Math.abs(Date.now() - stamp) < MISSING_MS) return;
  await adapter.remove(kept);
}

async function finishWrites(app: App): Promise<void> {
  const { adapter } = app.vault;
  const folder = folderOf(app);
  if (!(await adapter.exists(folder))) return;
  const copies = (await adapter.list(folder)).files.flatMap((kept): Copy[] => {
    const [, of, stamp] = COPY_NAME.exec(kept) ?? [];
    return of === undefined ? [] : [{ kept, of, stamp: Number(stamp) }];
  }).sort((a, b) => b.stamp - a.stamp);
  lastStamp = Math.max(lastStamp, copies[0]?.stamp ?? 0);
  // The latest copy of a file first; where that one cannot be used yet, an earlier one must not take its place.
  const waiting = new Set<string>();
  for (const copy of copies) {
    if (waiting.has(copy.of)) continue;
    await finishWrite(app, copy).catch((error: unknown) => {
      waiting.add(copy.of);
      console.error(`[Atlas] Could not finish the write kept in ${copy.kept}:`, error);
    });
  }
}

/** The look under way, which everyone who asks meanwhile waits for. */
const recoveries = new WeakMap<App, Promise<void>>();

/**
 * Settles once the writes that were stopped are finished: awaited before the campaigns and a scene are read.
 * A record file read before that is read again, as the vault reports the write that finished it.
 */
export function recoverCutWrites(app: App): Promise<void> {
  let recovery = recoveries.get(app);
  if (!recovery) {
    recovery = finishWrites(app)
      .catch((error: unknown) => { console.error('[Atlas] Could not look for unfinished writes:', error); })
      .finally(() => recoveries.delete(app));
    recoveries.set(app, recovery);
  }
  return recovery;
}
