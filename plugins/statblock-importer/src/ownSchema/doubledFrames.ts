import type { SchemaBlock } from '../bookSchema/schemaTypes';

/**
 * A frame that runs over two statblocks prints most labels twice. What one statblock of a kind prints twice is no field of
 * that kind, so one such frame would take the whole Book its fields: it gets a template of its own, until it is framed
 * right. Pure.
 */

/** A frame of two holds at least this many labels twice, and this share of its own. */
const LEAST_TWICE = 3;
const SHARE_TWICE = 0.5;

function isDoubled(block: SchemaBlock): boolean {
  const counts = new Map<string, number>();
  for (const item of block.items) if (item.kind === 'value' && item.label !== null) counts.set(item.property, (counts.get(item.property) ?? 0) + 1);
  const twice = [...counts.values()].filter((count) => count > 1).length;
  return twice >= LEAST_TWICE && twice >= SHARE_TWICE * counts.size;
}

/** The indexes of the statblocks to be written alike: all of them, or the frames of two apart, where they are the fewer. */
export function writtenAlike(blocks: readonly SchemaBlock[]): readonly (readonly number[])[] {
  const [doubled, single] = [blocks.flatMap((block, at) => (isDoubled(block) ? [at] : [])), blocks.flatMap((block, at) => (isDoubled(block) ? [] : [at]))];
  return doubled.length === 0 || doubled.length >= single.length ? [[...blocks.keys()]] : [single, doubled];
}
