import type { App } from 'obsidian';
import { readStatblockRecord } from '../statblocks/resolve/statblockRecord';
import type { ModifierStatblock } from './modifierFields';

/** The statblock of the note at `path` as initiative reads its modifier; null where the note defines none that can be read now. */
export async function readModifierStatblock(app: App, path: string): Promise<ModifierStatblock | null> {
  const read = await readStatblockRecord(app, path);
  return read && { fields: read.record, meanings: read.meanings, labels: read.labels, fantasy: read.fantasy };
}
