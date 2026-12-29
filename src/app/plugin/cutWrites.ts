import type { App, TFile } from 'obsidian';
import { hashText } from '../utils/hashing';
import { deviceId } from './deviceId';
import { ensureAdapterFolder } from './vaultFolders';

/**
 * Keeps a JSON file of the vault whole when Obsidian crashes or is killed while it writes it. Obsidian writes a file in
 * place: it is emptied and then filled, so a stop in between leaves it empty or cut. `writeWhole` (`wholeFiles.ts`)
 * replaces the file instead, which the vault takes for a deletion: it closes the views open on it and tells sync tools
 * the file is gone. So the text is first written to a copy in Atlas's hidden data folder, which goes once the file is
 * written; a copy still there at the next start is of a write that was stopped, and a file left cut gets its text from it.
 *
 * Every write has a copy of its own, so none takes another's away, in a folder of the device, so a synced data folder
 * mends no other device's files. A power cut may take both: Obsidian offers no way to have a text on the disk for sure.
 */
const KEPT_FOLDER = 'atlas-vtt/.atlas-data/unfinished-writes';
const COPY_NAME = /\/[0-9a-z]+\.(\d+)\.txt$/;
/** How long a copy waits for a file that is not there, or that nothing can read. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
/** A copy this young whose file is whole may be of a write about to begin, also of an Atlas just unloaded: it is left. */
const FRESH_MS = 60 * 1000;

const folderOf = (app: App): string => `${KEPT_FOLDER}/${deviceId(app)}`;

let lastStamp = 0;
/** The time, never the same twice: of two copies for one file the later one is told by it. */
const nextStamp = (): number => (lastStamp = Math.max(Date.now(), lastStamp + 1));

/** A cut JSON object never parses, nor does an empty file or one the disk filled with zeros. */
function isWhole(text: string): boolean {
  try {
    JSON.parse(text.replace(/^\uFEFF/, ''));
    return true;
  } catch {
    return false;
  }
}

/** Gives the file `text` where it is cut, in one step no other write comes between, and answers whether it was. Rejects for a file that is not there. */
async function mend({ vault: { adapter } }: App, path: string, text: string): Promise<boolean> {
  let isCut = false;
  await adapter.process(path, (current) => {
    isCut = !isWhole(current);
    return isCut ? text : current;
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
const letGo = (app: App, kept: string): Promise<void> => app.vault.adapter.remove(kept).catch(() => undefined);

/**
 * Runs `write`, which writes `text` into the file or leaves it as it is, with a copy of the text kept until it is done.
 * A write that fails and leaves the file cut gives it `before`.
 */
export async function whileKept<T>(app: App, file: TFile, text: string, write: () => Promise<T>, before = text): Promise<T> {
  const kept = await keep(app, file, text);
  let result: T;
  try {
    result = await write();
  } catch (error) {
    await mend(app, file.path, before).then(
      () => letGo(app, kept),
      (failed: unknown) => { console.error(`[Atlas] ${file.path} may be cut; its text is kept in ${kept}`, failed); },
    );
    throw error;
  }
  await letGo(app, kept);
  return result;
}

/**
 * `vault.process` for a JSON file, kept whole: what is written is always the text there is a copy of, so where another
 * writer changed the file meanwhile, `change` runs again on what it holds now. `change` is a function of the text alone.
 * A note is written without a copy: nothing could tell whether its text was cut.
 */
export async function processKept(app: App, file: TFile, change: (text: string) => string): Promise<string> {
  const { vault } = app;
  if (file.extension === 'md') return vault.process(file, change);
  for (;;) {
    // As `process` reads it: `vault.read` takes a byte order mark away.
    const seen = await vault.adapter.read(file.path);
    const planned = change(seen);
    if (planned === seen) return seen;
    let isUnchanged = false;
    await whileKept(app, file, planned, () => vault.process(file, (current) => {
      isUnchanged = current === seen;
      return isUnchanged ? planned : current;
    }), seen);
    if (isUnchanged) return planned;
  }
}

/** Finishes the write the copy at `kept` was made for, where it was stopped, and removes the copy; it stays while its file cannot be read. */
async function finishWrite(app: App, kept: string, stamp: number): Promise<void> {
  const { adapter } = app.vault;
  const copy = await adapter.read(kept);
  const end = copy.indexOf('\n');
  const text = copy.slice(end + 1);
  // A copy that was itself cut was stopped before its file was touched.
  if (end > 0 && isWhole(text) && Date.now() - stamp < KEPT_MS) {
    const path = copy.slice(0, end);
    // Deleted or renamed since, or out of reach for now: which of them, no adapter tells.
    if (!(await adapter.exists(path))) return;
    if (!(await mend(app, path, text)) && Date.now() - stamp < FRESH_MS) return;
  }
  await adapter.remove(kept);
}

async function finishWrites(app: App): Promise<void> {
  const { adapter } = app.vault;
  const folder = folderOf(app);
  if (!(await adapter.exists(folder))) return;
  const copies = (await adapter.list(folder)).files.flatMap((kept) => {
    const stamp = COPY_NAME.exec(kept)?.[1];
    return stamp === undefined ? [] : [{ kept, stamp: Number(stamp) }];
  });
  // The latest first: it mends the file, and the ones before find it whole.
  for (const { kept, stamp } of copies.sort((a, b) => b.stamp - a.stamp)) {
    await finishWrite(app, kept, stamp).catch((error: unknown) => { console.error(`[Atlas] Could not finish the write kept in ${kept}:`, error); });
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
