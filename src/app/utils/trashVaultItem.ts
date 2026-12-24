import type { App, TAbstractFile } from 'obsidian';
import { inPool } from './inPool';

/** Concurrent trash operations; bounded so Electron / OS trash APIs stay responsive. */
const TRASH_CONCURRENCY = 8;

/**
 * Moves `item` to the trash. An item already gone from disk counts as trashed:
 * Obsidian's file list can trail the disk when files change outside Obsidian
 * (git, sync tools), and trashing such an item fails although nothing is left
 * to remove. Any other failure is thrown.
 */
export async function trashVaultItem(app: App, item: TAbstractFile): Promise<void> {
  try {
    await app.fileManager.trashFile(item);
  } catch (error) {
    if (await app.vault.adapter.exists(item.path)) throw error;
  }
}

/**
 * Moves every item in `items` to the trash with bounded concurrency. Runs the first item
 * alone so `.trash/` exists before concurrent moves start, and serializes items that share
 * a filename (case-insensitively) so Obsidian's trash collision naming cannot race.
 * `onResult` reports each item's outcome; failures are passed there rather than aborting
 * the rest of the batch.
 */
export async function trashVaultItems<T extends TAbstractFile>(
  app: App,
  items: readonly T[],
  onResult?: (item: T, error: unknown) => void,
): Promise<void> {
  const [first, ...rest] = items;
  if (!first) return;
  const trashOne = async (item: T): Promise<void> => {
    try {
      await trashVaultItem(app, item);
      onResult?.(item, null);
    } catch (error) {
      onResult?.(item, error);
    }
  };
  await trashOne(first);
  if (rest.length === 0) return;

  const byName = new Map<string, T[]>();
  for (const item of rest) {
    const key = item.name.toLowerCase();
    const bucket = byName.get(key);
    if (bucket) bucket.push(item);
    else byName.set(key, [item]);
  }
  await inPool([...byName.values()], TRASH_CONCURRENCY, async (bucket) => {
    for (const item of bucket) await trashOne(item);
  });
}
