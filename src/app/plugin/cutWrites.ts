import type { App, TFile } from 'obsidian';
import { hashText } from '../utils/hashing';
import { ensureAdapterFolder } from './vaultFolders';

/**
 * Keeps a JSON file of the vault whole across a crash, a kill or a power cut. Obsidian writes a file in place: it is
 * emptied and then filled, so a stop in between leaves it empty or cut. `writeWhole` (`wholeFiles.ts`) replaces the
 * file instead, which the vault takes for a deletion: it closes the views open on it and tells sync tools the file is
 * gone. So the text is first written to a copy in Atlas's hidden data folder, which goes once the file is written;
 * a copy still there at the next start is a write that was stopped, and a file it left cut gets its text from it.
 */
const KEPT_FOLDER = 'atlas-vtt/.atlas-data/unfinished-writes';

/** The copy names its file in its first line, so its own name only has to be a valid one. */
const keptPathOf = (path: string): string => `${KEPT_FOLDER}/${hashText(path)}.txt`;

/** A cut JSON object never parses, nor does an empty file or one the disk filled with zeros. */
function isWhole(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Gives the file the copy at `kept` was made for its text back where it is cut, and removes the copy. Throws, the copy still there, while either cannot be read or written. */
async function finishWrite({ vault: { adapter } }: App, kept: string): Promise<void> {
  const copy = await adapter.read(kept);
  const end = copy.indexOf('\n');
  const path = copy.slice(0, end);
  const text = copy.slice(end + 1);
  // A copy that was itself cut was stopped before its file was touched. A file that is gone was deleted since.
  if (end > 0 && keptPathOf(path) === kept && isWhole(text) && (await adapter.exists(path)) && !isWhole(await adapter.read(path))) {
    await adapter.write(path, text);
  }
  await adapter.remove(kept);
}

/** Runs `write`, which writes `text` into the vault file at `path`, with a copy of the text kept until it is done. */
export async function whileKept<T>(app: App, path: string, text: string, write: () => Promise<T>): Promise<T> {
  const { adapter } = app.vault;
  const kept = keptPathOf(path);
  const keep = (): Promise<void> => adapter.write(kept, `${path}\n${text}`);
  // The folder is there but for the first write of a vault, or when someone deleted it.
  await keep().catch(async () => {
    await ensureAdapterFolder(app, KEPT_FOLDER);
    await keep();
  });
  try {
    const result = await write();
    // One left behind is removed at the next start, which finds its file whole.
    await adapter.remove(kept).catch(() => undefined);
    return result;
  } catch (error) {
    await finishWrite(app, kept).catch((failed: unknown) => { console.error(`[Atlas] ${path} may be cut; its text is kept in ${kept}`, failed); });
    throw error;
  }
}

/**
 * `vault.process` for a JSON file, kept whole. `change` is a function of the text alone and may run twice: on the text
 * the copy is made from, and on what the file holds then where another writer came between. A text that is no JSON (a
 * note) is written without a copy: nothing could tell whether it was cut.
 */
export async function processKept(app: App, file: TFile, change: (text: string) => string): Promise<string> {
  const { vault } = app;
  const seen = await vault.read(file);
  const planned = change(seen);
  if (planned === seen) return seen;
  const write = (): Promise<string> => vault.process(file, (current) => (current === seen ? planned : change(current)));
  return isWhole(planned) ? whileKept(app, file.path, planned, write) : write();
}

const recoveries = new WeakMap<App, Promise<void>>();

async function finishWrites(app: App): Promise<void> {
  const { adapter } = app.vault;
  if (!(await adapter.exists(KEPT_FOLDER))) return;
  for (const kept of (await adapter.list(KEPT_FOLDER)).files) {
    await finishWrite(app, kept).catch((error: unknown) => { console.error(`[Atlas] Could not finish the write kept in ${kept}:`, error); });
  }
}

/**
 * Settles once the writes stopped before this start are finished: awaited before the campaigns and a scene are read.
 * A record file read before that is read again, as the vault reports the write that finished it.
 */
export function recoverCutWrites(app: App): Promise<void> {
  let recovery = recoveries.get(app);
  if (!recovery) {
    recovery = finishWrites(app).catch((error: unknown) => { console.error('[Atlas] Could not look for unfinished writes:', error); });
    recoveries.set(app, recovery);
  }
  return recovery;
}
