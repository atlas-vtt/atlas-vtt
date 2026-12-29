import { keyOf } from './printedLines';
import { disagreeing } from './pairedNumbers';
import type { SchemaBlock, SchemaItem } from './schemaTypes';

/** What in a statblock looks wrong beside its siblings, so it is shown as unsure rather than reaching a note unseen. */

/** Said last: it stands for no other, and a token takes the number beside such a letter. */
export const UNSURE_LETTERS = 'a letter may be misread';

const SENTENCE_END = /[.!?:)\]"'\u2019\u201d]$/;

const count = (text: string, marks: RegExp): number => (text.match(marks) ?? []).length;

/** How long a value is without what it adds in brackets. */
const saidLength = (value: string): number => value.replace(/\([^()]*\)/g, '').trim().length;

/** What is wrong with a text by itself, whatever stands around it; null for nothing. */
function flawIn(text: string): string | null {
  if (/\ufffd/.test(text)) return 'a sign the book gives no letter for';
  if (count(text, /\(/g) !== count(text, /\)/g) || count(text, /\[/g) !== count(text, /\]/g)) return 'a bracket is open';
  // "MycoNIiD", "HEADSubdermal": capitals inside a word are misread, or two words ran together.
  if (/\p{Ll}\p{Lu}{2,}\p{Ll}|\p{Lu}{3,}\p{Ll}{3,}/u.test(text)) return 'letters misread or run together';
  return null;
}

/** A name that reads like a piece of a sentence. */
function oddName(name: string): boolean {
  const words = name.split(/\s+/);
  return (/^\p{Ll}/u.test(name) && words.length >= 3) || /[,\u2013-]$/.test(name) || (words.length >= 6 && words.filter((word) => /^\p{Ll}{3,}/u.test(word)).length >= 0.5 * words.length);
}

/** Numbers no label was found for: the page was cut where it should not have been. */
const strayNumber = (item: SchemaItem | undefined): boolean => item?.kind === 'text' && item.heading === null && /^[+\u2212\u2013-]?\d+([ /][+\u2212\u2013-]?\d+)*$/.test(item.value);

export function withDoubts(blocks: readonly SchemaBlock[]): SchemaBlock[] {
  const labels = new Map<string, number>();
  const lengths = new Map<string, number[]>();
  const closes = { all: 0, stop: 0 };
  for (const { items } of blocks) for (const item of items) {
    if (item.kind === 'value' && item.label) labels.set(item.label, (labels.get(item.label) ?? 0) + 1);
    if (item.kind === 'value') lengths.set(item.property, [...(lengths.get(item.property) ?? []), saidLength(item.value)]);
    if (item.kind === 'entry' && item.value.length > 60) {
      closes.all++;
      if (SENTENCE_END.test(item.value)) closes.stop++;
    }
  }
  const usual = [...labels].filter(([label, count]) => count >= 0.3 * blocks.length && label.length >= 2).map(([label]) => label);
  const stops = closes.all >= 3 && closes.stop >= 0.8 * closes.all;
  const odd = disagreeing(blocks);
  const doubtOf = (item: SchemaItem, before: SchemaItem | undefined, next: SchemaItem | undefined, own: ReadonlySet<string>): string | null => {
    if (item.kind === 'name' && oddName(item.value)) return 'reads like a piece of a sentence';
    const flaw = item.kind === 'heading' ? null : flawIn(`${item.label ?? ''} ${item.value}`);
    if (flaw) return flaw;
    if ((item.kind === 'value' || item.kind === 'entry') && item.table === undefined && (strayNumber(before) || strayNumber(next))) return 'a number without a label stands beside it';
    // A label its siblings have, printed inside this value and missing as a value of its own.
    const swallowed = usual.find((label) => !own.has(keyOf(label)) && new RegExp(`(^|[\\s,;])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s:]`, 'u').test(item.value));
    if (swallowed && item.kind !== 'heading') return `holds ${swallowed}`;
    if (item.kind === 'entry' && next?.kind === 'text' && next.heading === item.heading && next.value.length > 20) return 'text under it may belong to it';
    if (item.kind === 'entry' && stops && item.value.length > 60 && !SENTENCE_END.test(item.value)) return 'breaks off';
    if (odd.has(item)) return 'its two numbers do not agree as its siblings\u2019 do';
    const others = lengths.get(item.property) ?? [];
    const middle = [...others].sort((a, b) => a - b)[Math.floor(others.length / 2)] ?? 0;
    if (item.kind === 'value' && others.length >= 4 && middle <= 12 && saidLength(item.value) > 4 * Math.max(6, middle)) return 'longer than its siblings';
    return null;
  };
  return blocks.map(({ items }) => {
    const own = new Set(items.flatMap((item) => (item.label ? [keyOf(item.label)] : [])));
    return { items: items.map((item, at) => {
      const doubt = item.doubt ?? (item.sure ? null : doubtOf(item, items[at - 1], items[at + 1], own)) ?? (item.unsureLetters ? UNSURE_LETTERS : null);
      return doubt === item.doubt ? item : { ...item, doubt };
    }) };
  });
}
