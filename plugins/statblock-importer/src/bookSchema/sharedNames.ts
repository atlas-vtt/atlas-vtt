import { keyOf } from './printedLines';
import type { SchemaBlock, SchemaItem } from './schemaTypes';

/**
 * Names that are labels: "Climb 4" under a heading reads as an entry of its list, but where the siblings print the
 * same name with a value as short, or where a number is all it says, it is a value under its label.
 */

/** Longer than this it is told, not measured. */
const SHORT = 40;
/** A number, dice or a dash, with a word or a bracket behind it at most. */
const MEASURE = /^(?:[+\u2212\u2013-]?\d*d?\d+(?:\s?[+\u2212\u2013-]\s?\d+)?[%+.]?|[\u2014\u2013-])(?:\s\S{1,12})?$/iu;

const isNamed = (item: SchemaItem): boolean => item.kind === 'entry' && item.table === undefined && item.label !== null && item.property.startsWith('entries:') && item.value !== '';
const isShort = (item: SchemaItem): boolean => item.value.length <= SHORT && !/[.!?]\s/.test(item.value);

/** The statblocks with every such entry as the value it is. */
export function withSharedNames(blocks: readonly SchemaBlock[]): SchemaBlock[] {
  const seen = new Map<string, { frames: number; short: number; all: number }>();
  for (const { items } of blocks) {
    const own = new Set<string>();
    for (const item of items) if (isNamed(item)) {
      const key = keyOf(item.label ?? '');
      const { frames, short, all } = seen.get(key) ?? { frames: 0, short: 0, all: 0 };
      seen.set(key, { frames: frames + Number(!own.has(key)), short: short + Number(isShort(item)), all: all + 1 });
      own.add(key);
    }
  }
  const isLabel = (item: SchemaItem): boolean => {
    const said = seen.get(keyOf(item.label ?? ''));
    return (said !== undefined && said.frames >= Math.max(2, 0.5 * blocks.length) && said.short >= 0.8 * said.all && isShort(item)) || MEASURE.test(item.value);
  };
  return blocks.map(({ items }) => {
    const labels = items.map((item) => isNamed(item) && isLabel(item));
    const isValue = (at: number): boolean => labels[at] === true || items[at]?.kind === 'value';
    const isEntry = (at: number): boolean => items[at]?.kind === 'entry' && !isValue(at);
    // One short line between the longer ones of an entry ("Range 5 ft., one target", "Hit 13", "Damage ...") is a part of it.
    const isPart = (at: number): boolean => (isEntry(at - 1) || isEntry(at + 1)) && !isValue(at - 1) && !isValue(at + 1);
    return { items: items.map((item, at) => (labels[at] && !isPart(at) ? { ...item, kind: 'value', property: `label:${keyOf(item.label ?? '')}` } : item)) };
  });
}
