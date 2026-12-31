import type { App } from 'obsidian';
import { hashText } from '../utils/hashing';
import { deviceId } from './deviceId';

/**
 * Atlas 0.26.0 and 0.26.1 wrote a copy of a JSON file's text to Atlas's hidden data folder right before the file itself, so
 * that a file left empty or cut by a crash got its text at the next start. Making the copy took a write past Obsidian's
 * file functions, and Obsidian's plugin review takes a plugin that does so, and unpacks archives, for one that replaces
 * its own code. No copy is made any more. Those still there are of writes that were stopped: they are used, and removed.
 */
const KEPT_FOLDER = 'atlas-vtt/.atlas-data/unfinished-writes';
const COPY_NAME = /\/([0-9a-z]+)\.(\d+)\.txt$/;
/** How long a copy waits for a file that is not there: deleted, or out of reach for now, which no adapter tells apart. */
const MISSING_MS = 30 * 24 * 60 * 60 * 1000;

/** A folder of the device, so a synced data folder mends no other device's files. */
const folderOf = (app: App): string => `${KEPT_FOLDER}/${deviceId(app)}`;

/** Whether `text` is a whole JSON text: one cut short never parses. */
function isWhole(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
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
    // The check and the write are one step no other write comes between.
    await adapter.process(copy.path, (current) => (isCutFrom(current, copy.text) ? copy.text : current));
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
