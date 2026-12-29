import type { App, TFile } from 'obsidian';
import { hashText } from '../utils/hashing';
import { settledWithin } from '../utils/settledWithin';
import { deviceId } from './deviceId';
import { ensureAdapterFolder } from './vaultFolders';

/**
 * Keeps a JSON file of the vault whole when Obsidian crashes or is killed while it writes it. Obsidian writes a file in
 * place: it is emptied and then filled, so a stop in between leaves it empty or cut. `writeWhole` (`wholeFiles.ts`)
 * replaces the file instead, which the vault takes for a deletion: it closes the views open on it and tells sync tools
 * the file is gone. So the text is first written to a copy in Atlas's hidden data folder, which goes once the file is
 * written; a copy still there at the next start is of a write that was stopped, and a file left cut gets its text from it.
 *
 * The copies lie in a folder of the device, so a synced data folder mends no other device's files. A power cut may take
 * file and copy both: Obsidian offers no way to have a text on the disk for sure.
 */
const KEPT_FOLDER = 'atlas-vtt/.atlas-data/unfinished-writes';
const COPY_NAME = /\/([0-9a-z]+)\.(\d+)\.txt$/;
/** How long a copy waits for a file that is not there: deleted, or out of reach for now, which no adapter tells apart. */
const MISSING_MS = 30 * 24 * 60 * 60 * 1000;
/** A copy this young whose file is whole may be of a write an Atlas just unloaded is about to begin: it is left. */
const FRESH_MS = 60 * 1000;
/** How long a write may keep the next one of its file waiting: it may never end. */
const TURN_MS = 5000;

const folderOf = (app: App): string => `${KEPT_FOLDER}/${deviceId(app)}`;

/** Rises with every copy, also where the clock is set back: of two copies for one file it tells the later one. */
let lastStamp = 0;
const nextStamp = (): number => (lastStamp = Math.max(Date.now(), lastStamp + 1));

interface UnderWay {
  /** The copies whose write is not over. */
  readonly copies: Set<string>;
  /** The last write of each file, by path, and when it began. */
  readonly turns: Map<string, { readonly write: Promise<unknown>; readonly since: number }>;
}

const underWay = new WeakMap<App, UnderWay>();

function underWayIn(app: App): UnderWay {
  let writes = underWay.get(app);
  if (!writes) underWay.set(app, (writes = { copies: new Set(), turns: new Map() }));
  return writes;
}

/** Runs `write` once the write of the same file before it is over, so what it reads and plans still holds as it writes. */
function inTurn<T>(app: App, path: string, write: () => Promise<T>): Promise<T> {
  const { turns } = underWayIn(app);
  const before = turns.get(path);
  const patience = before ? before.since + TURN_MS - Date.now() : 0;
  const turn = before && patience > 0 ? settledWithin(before.write, patience).then(write) : write();
  const mine = { write: turn, since: Date.now() + Math.max(0, patience) };
  turns.set(path, mine);
  const over = (): void => { if (turns.get(path) === mine) turns.delete(path); };
  void turn.then(over, over);
  return turn;
}

/** Whether `copy` is a whole text: a cut JSON object never parses. */
function isWhole(copy: string): boolean {
  try {
    JSON.parse(copy);
    return true;
  } catch {
    return false;
  }
}

/** Whether `current` is what a stopped write of `text` leaves: nothing, zeros, or its beginning. Anything else is someone's, however broken. */
function isCutFrom(current: string, text: string): boolean {
  const left = current.replace(/[\0\uFFFD]+$/, '');
  return left.trim() === '' || (left.length < text.length && text.startsWith(left));
}

/** Gives the file `healed` where a write of `text` left it cut, in one step no other write comes between, and answers whether it was. Rejects for a file that is not there. */
async function mend({ vault: { adapter } }: App, path: string, text: string, healed = text): Promise<boolean> {
  let isCut = false;
  await adapter.process(path, (current) => {
    isCut = isCutFrom(current, text);
    return isCut ? healed : current;
  });
  return isCut;
}

/** Keeps a copy of `text` for the file, and answers where: the file is where the copy says, also when it was just renamed. */
async function keep(app: App, file: TFile, text: string): Promise<string> {
  const { adapter } = app.vault;
  for (;;) {
    const { path } = file;
    const folder = folderOf(app);
    const kept = `${folder}/${hashText(path)}.${nextStamp()}.txt`;
    underWayIn(app).copies.add(kept);
    const write = (): Promise<void> => adapter.write(kept, `${path}\n${text}`);
    try {
      // The folder is there but for the first write of a vault, or when someone deleted it.
      await write().catch(() => ensureAdapterFolder(app, folder).then(write));
    } catch (error) {
      await letGo(app, kept);
      throw error;
    }
    if (file.path === path) return kept;
    await letGo(app, kept);
  }
}

/** One that cannot be removed goes at the next start, which finds its file whole. */
async function letGo(app: App, kept: string): Promise<void> {
  await app.vault.adapter.remove(kept).catch(() => undefined);
  underWayIn(app).copies.delete(kept);
}

/** Runs `write` with a copy of `text`; where it fails and leaves the file cut, the file gets `before`. */
async function writeKept<T>(app: App, file: TFile, text: string, write: () => Promise<T>, before: string): Promise<T> {
  const kept = await keep(app, file, text);
  let result: T;
  try {
    result = await write();
  } catch (error) {
    await mend(app, file.path, text, before).then(
      () => letGo(app, kept),
      (failed: unknown) => {
        underWayIn(app).copies.delete(kept);
        console.error(`[Atlas] ${file.path} may be cut; its text is kept in ${kept}`, failed);
      },
    );
    throw error;
  }
  await letGo(app, kept);
  return result;
}

/**
 * Runs `write`, which writes `text` into the file or leaves it as it is, with a copy of the text kept until it is done.
 * A write that fails and leaves the file cut gives it the text all the same: it is the newest there is.
 */
export const whileKept = <T>(app: App, file: TFile, text: string, write: () => Promise<T>): Promise<T> =>
  inTurn(app, file.path, () => writeKept(app, file, text, write, text));

/**
 * `vault.process` for a JSON file, kept whole: what is written is always the text there is a copy of, so where another
 * program changed the file meanwhile, `change` runs again on what it holds now. `change` is a function of the text alone.
 * A write that fails leaves the file as it was. A note is written without a copy: nothing could tell whether it was cut.
 */
export function processKept(app: App, file: TFile, change: (text: string) => string): Promise<string> {
  const { vault } = app;
  if (file.extension === 'md') return vault.process(file, change);
  return inTurn(app, file.path, async () => {
    for (;;) {
      // As `process` reads it: `vault.read` takes a byte order mark away.
      const seen = await vault.adapter.read(file.path);
      const planned = change(seen);
      if (planned === seen) return seen;
      let isUnchanged = false;
      await writeKept(app, file, planned, () => vault.process(file, (current) => {
        isUnchanged = current === seen;
        return isUnchanged ? planned : current;
      }), seen);
      if (isUnchanged) return planned;
    }
  });
}

interface Copy {
  readonly kept: string;
  /** The hash of its file's path. */
  readonly of: string;
  readonly stamp: number;
}

/** Finishes the write the copy was made for, where it was stopped, and removes the copy; it stays while its file is out of reach. */
async function finishWrite(app: App, { kept, of, stamp }: Copy): Promise<void> {
  const { adapter } = app.vault;
  const copy = await adapter.read(kept);
  const end = Math.max(0, copy.indexOf('\n'));
  const path = copy.slice(0, end);
  const text = copy.slice(end + 1);
  // One that was itself cut was stopped before its file was touched.
  if (hashText(path) === of && isWhole(text)) {
    // Either way: a clock set back makes an old copy look younger than new.
    const age = Math.abs(Date.now() - stamp);
    const isLeft = (await adapter.exists(path)) ? !(await mend(app, path, text)) && age < FRESH_MS : age < MISSING_MS;
    if (isLeft) return;
  }
  await adapter.remove(kept);
}

async function finishWrites(app: App): Promise<void> {
  const { adapter } = app.vault;
  const folder = folderOf(app);
  if (!(await adapter.exists(folder))) return;
  const copies = (await adapter.list(folder)).files.flatMap((kept): Copy[] => {
    const [, of, stamp] = COPY_NAME.exec(kept) ?? [];
    return of === undefined || underWayIn(app).copies.has(kept) ? [] : [{ kept, of, stamp: Number(stamp) }];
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
