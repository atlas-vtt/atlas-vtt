import { listOf } from '../bookSchema/propertyPlan';
import type { SchemaBlock, SchemaItem } from '../bookSchema/schemaTypes';

/**
 * A frame that runs over two statblocks prints most labels twice. A label some statblock prints twice becomes a line of a
 * list in every statblock of its kind, so one such frame would take the whole Book its fields: in it, what stands there a
 * second time is a line of a list, and the others keep theirs. Pure.
 */

/** A frame of two holds at least this many labels twice, and this share of its own. */
const LEAST_TWICE = 3;
const SHARE_TWICE = 0.5;

const labelled = (item: SchemaItem): boolean => item.kind === 'value' && item.label !== null;

function repeats(block: SchemaBlock): ReadonlySet<SchemaItem> {
  const seen = new Set<string>();
  return new Set(block.items.filter((item) => {
    if (!labelled(item)) return false;
    const again = seen.has(item.property);
    seen.add(item.property);
    return again;
  }));
}

function isDoubled(block: SchemaBlock, again: ReadonlySet<SchemaItem>): boolean {
  const twice = new Set([...again].map((item) => item.property)).size;
  return twice >= LEAST_TWICE && twice >= SHARE_TWICE * new Set(block.items.filter(labelled).map((item) => item.property)).size;
}

const asLine = ({ table: _table, ...item }: SchemaItem): SchemaItem => ({ ...item, kind: 'entry', property: listOf(item) });

/** The statblocks with the frames of two, where they are the fewer, holding their second labels as lines. */
export function withoutDoubles(blocks: readonly SchemaBlock[]): SchemaBlock[] {
  const again = blocks.map(repeats);
  const doubled = blocks.map((block, at) => isDoubled(block, again[at] ?? new Set()));
  if (2 * doubled.filter(Boolean).length > blocks.length) return [...blocks];
  return blocks.map((block, at) => (doubled[at] ? { items: block.items.map((item) => (again[at]?.has(item) ? asLine(item) : item)) } : block));
}
