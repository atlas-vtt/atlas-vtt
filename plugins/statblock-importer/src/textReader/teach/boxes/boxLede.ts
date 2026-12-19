import type { BookLine, Detection, StatRecord } from '../../../detect/detectTypes';
import { wordsOf } from '../../../profiles/profileLimits';
import { readVariant } from '../../align/variantContext';
import { plainRules } from '../../profile/bookFacts';

/**
 * The look each detected kind sets its descriptions in, from its records. Of the lines between a
 * name and its stats, the style (colour and weight, whatever the face, as the description is read)
 * that sets the most words in most records of a kind is the description's, unless two records of
 * the Book share text in it: a description is one creature's own, while shared text is printed by
 * the layout (a table's header) or names a class many creatures fall in (a line of size, type and
 * alignment), and either way the rules decide. A class line can be unique within a small kind, so
 * the whole Book is asked. Rules alone find a description only in italics, and books set it upright
 * too. A kind of one record tells a value from a printed line in no way, so it gets none. The
 * records of a kind tell what a second box of it would, so the look does not wait for the user's
 * boxes, and the Book is read once when it opens.
 */

/** Records of one kind it takes to tell values from printed lines. */
const MIN_RECORDS = 2;

interface StyleText {
  readonly text: string;
  /** Words set in each look of the style. */
  readonly looks: ReadonlyMap<string, number>;
}

function styleOf(look: string): string {
  return look.split('|').slice(1).join('|');
}

function stylesOf(lines: readonly BookLine[], detection: Detection, records: readonly StatRecord[]): Map<string, StyleText>[] {
  return readVariant(lines, records, plainRules(detection)).readings.map((reading) => {
    const styles = new Map<string, StyleText>();
    for (const slot of reading.slots) {
      const style = styleOf(slot.look);
      const known = styles.get(style);
      const looks = new Map(known?.looks);
      looks.set(slot.look, (looks.get(slot.look) ?? 0) + wordsOf(slot.text).length);
      styles.set(style, { text: `${known?.text ?? ''} ${slot.text}`, looks });
    }
    return styles;
  });
}

function wordsPerLook(styles: readonly StyleText[]): Map<string, number> {
  const looks = new Map<string, number>();
  for (const style of styles) for (const [look, words] of style.looks) looks.set(look, (looks.get(look) ?? 0) + words);
  return looks;
}

/** The styles in which two records share their text. */
function sharedStyles(all: readonly Map<string, StyleText>[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const styles of all) {
    for (const [style, { text }] of styles) {
      const key = `${style}\n${text}`;
      if (seen.has(key)) shared.add(style);
      seen.add(key);
    }
  }
  return shared;
}

function ledeOf(each: readonly Map<string, StyleText>[], shared: ReadonlySet<string>): string | null {
  let best: { style: string; words: Map<string, number>; total: number } | null = null;
  for (const style of [...new Set(each.flatMap((styles) => [...styles.keys()]))].sort()) {
    const all = each.flatMap((styles) => styles.get(style) ?? []);
    if (all.length <= each.length / 2) continue;
    const words = wordsPerLook(all);
    const total = [...words.values()].reduce((sum, count) => sum + count, 0);
    if (!best || total > best.total) best = { style, words, total };
  }
  if (!best || shared.has(best.style)) return null;
  return [...best.words].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

/** The description look of each detected kind of at least `MIN_RECORDS` records. */
export function ledeLooks(lines: readonly BookLine[], detection: Detection): Map<string, string> {
  const { records } = detection;
  const all = stylesOf(lines, detection, records);
  const shared = sharedStyles(all);
  const byKind = new Map<string, Map<string, StyleText>[]>();
  records.forEach((record, index) => {
    const styles = all[index];
    if (styles) byKind.set(record.variant, [...(byKind.get(record.variant) ?? []), styles]);
  });
  const ledes = new Map<string, string>();
  for (const [kind, each] of byKind) {
    const lede = each.length >= MIN_RECORDS ? ledeOf(each, shared) : null;
    if (lede) ledes.set(kind, lede);
  }
  return ledes;
}
