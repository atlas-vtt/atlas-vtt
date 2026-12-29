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

/** Removes a copy that was written. */
type LetGo = () => void;

/** What this session knows of writes that failed, by the file's path. */
interface FailedWrites {
  /** The copy of each file's last write that failed, which a later write of the file makes useless. */
  readonly left: Map<string, LetGo>;
  /**
   * Files whose write Obsidian stopped waiting for: after a minute it lets the next operation go, and the write may still
   * reach its file. Nothing mends such a file before the next start, or the two writes would end up in one another.
   */
  readonly stillRunning: Set<string>;
}

const failedWrites = new WeakMap<App, FailedWrites>();

function failedIn(app: App): FailedWrites {
  let failed = failedWrites.get(app);
  if (!failed) failedWrites.set(app, (failed = { left: new Map(), stillRunning: new Set() }));
  return failed;
}

function letGoLeft(app: App, path: string): void {
  const { left } = failedIn(app);
  left.get(path)?.();
  left.delete(path);
}

/** Whether `text` is a whole JSON text: one cut short never parses. */
function isWhole(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Writes the copy of `text` for the file at `path`; null where files are written without one. No trouble with it stops the write itself. */
function keep(app: App, path: string, text: string): LetGo | null {
  const files = isNote(path) ? null : syncFilesOf(app.vault.adapter);
  // On a disk that is nearly full the copy could take the very room the file needs.
  if (!files?.hasRoomBeside(text)) return null;
  let kept = '';
  try {
    kept = `${folderOf(app)}/${hashText(path)}.${nextStamp()}.txt`;
    files.write(kept, `${JSON.stringify(path)}\n${text}`);
  } catch (error) {
    if (kept) files.remove(kept);
    console.error(`[Atlas] ${path} is written without a copy`, error);
    return null;
  }
  letGoLeft(app, path);
  return () => files.remove(kept);
}

/** The copy stays, so the next look mends the file if it was left cut. The file is not touched here, where the write may not be over. */
function failed(app: App, path: string, letGo: LetGo | null, error: unknown): void {
  const { left, stillRunning } = failedIn(app);
  if (letGo) left.set(path, letGo);
  const isOver = error instanceof Error && 'code' in error;
  if (!isOver) stillRunning.add(path);
}

/** `vault.process` for a JSON file, kept whole. A note is written as ever: nothing could tell whether its text was cut. */
export async function processKept(app: App, file: TFile, change: (text: string) => string): Promise<string> {
  // The path Obsidian writes to, also where the file is renamed before its turn comes.
  const { path } = file;
  const write = { isBegun: false, letGo: null as LetGo | null };
  try {
    const held = await app.vault.process(file, (current) => {
      const text = change(current);
      if (text === current) return text;
      write.letGo = keep(app, path, text);
      write.isBegun = true;
      return text;
    });
    write.letGo?.();
    // Also where nothing was left to write: the write that failed before had reached the file after all, unless it may still come.
    const { left, stillRunning } = failedIn(app);
    if (write.isBegun || (left.has(path) && !stillRunning.has(path) && isWhole(held))) letGoLeft(app, path);
    return held;
  } catch (error) {
    if (write.isBegun) failed(app, path, write.letGo, error);
    throw error;
  }
}

/** `vault.create` for a JSON file, kept whole. */
export async function createKept(app: App, path: string, text: string): Promise<TFile> {
  // A path that is taken is refused, and the file there is not this one's to finish.
  if (app.vault.getAbstractFileByPath(path)) return app.vault.create(path, text);
  const letGo = keep(app, path, text);
  try {
    const file = await app.vault.create(path, text);
    letGo?.();
    letGoLeft(app, path);
    return file;
  } catch (error) {
    if (error instanceof Error && /already exists/i.test(error.message)) letGo?.();
    else failed(app, path, letGo, error);
    throw error;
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
    return typeof path === 'string' && hashText(path) === of && isWhole(text) ? { path, text } : null;
  } catch {
    return null;
  }
}

/** Whether `current` is what a stopped write of `text` leaves: nothing, zeros, or its beginning. Anything else is someone's, however broken. */
function isCutFrom(current: string, text: string): boolean {
  const left = current.replace(/[\0\uFFFD]+$/, '');
  return left.trim() === '' || (current !== text && text.startsWith(left));
}

/** Finishes the write the copy was made for, where it was stopped, and removes the copy; it stays while its file is out of reach. */
async function finishWrite(app: App, { kept, of, stamp }: Copy): Promise<void> {
  const { adapter } = app.vault;
  const copy = readCopy(await adapter.read(kept), of);
  if (copy && (await adapter.exists(copy.path))) {
    const isRunning = (): boolean => failedIn(app).stillRunning.has(copy.path);
    // The checks and the write are one step no other write comes between.
    await adapter.process(copy.path, (current) => (!isRunning() && isCutFrom(current, copy.text) ? copy.text : current));
    if (isRunning()) return;
    // Either way: a clock set back makes an old copy look younger than new.
  } else if (copy && Math.abs(Date.now() - stamp) < MISSING_MS) return;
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
