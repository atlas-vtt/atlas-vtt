import type { DataAdapter } from 'obsidian';

/**
 * Files of Atlas's own data that it rewrites whole, kept whole across a reload, a quit or a crash. Obsidian's
 * `adapter.write` empties the file and writes it in place, so a stop in between leaves it cut or empty. A whole write
 * writes the temporary file beside it, removes the file and renames the temporary one, so the disk holds, after every
 * step, the text held before or the text written (`tests/unit/wholeFiles.test.ts`, and for the books file every call
 * of every edit in `tests/unit/books/bookStoreFaults.test.ts`). Only the first write of a file that was not there yet
 * can leave a cut temporary file alone, which its reader finds unreadable and sets aside, as there was nothing before.
 */
export type WholeFiles = Pick<DataAdapter, 'exists' | 'write' | 'remove' | 'rename'>;

export const temporaryOf = (path: string): string => `${path}.tmp`;

/**
 * Where the file's text is: the file, else the temporary file a write stopped between removing the file and renaming
 * left alone; null for neither. The file is looked for again after it: another writer (an Atlas unloading) may have
 * renamed the temporary one between the two looks.
 */
export async function wholeFileAt(files: Pick<DataAdapter, 'exists'>, path: string): Promise<string | null> {
  for (const candidate of [path, temporaryOf(path), path]) if (await files.exists(candidate)) return candidate;
  return null;
}

/**
 * Writes `text` as the file at `path`. Rejects where the next read would find the text held before; resolves once it
 * would find `text`, which it does from the temporary file alone as soon as the file is removed, so a rename that fails
 * then is no failure of the write. `beforeWriting` runs right before the text is written, and may throw to stop it
 * (Atlas unloaded meanwhile).
 */
export async function writeWhole(files: WholeFiles, path: string, text: string, beforeWriting = (): void => undefined): Promise<void> {
  const temporary = temporaryOf(path);
  let present = await files.exists(path);
  // A temporary file standing alone holds the text held: it becomes the file before the temporary one is written over.
  if (!present && (await files.exists(temporary))) {
    await files.rename(temporary, path);
    present = true;
  }
  beforeWriting();
  await files.write(temporary, text);
  if (present) await files.remove(path);
  await files.rename(temporary, path).catch(async (error: unknown) => {
    // Another writer placed the file or took the temporary one. A look that fails finds neither.
    if ((await files.exists(path).catch(() => false)) || !(await files.exists(temporary).catch(() => true))) throw error;
    console.error(`[Atlas] ${path} is written to its temporary file, which the next write renames`, error);
  });
}
