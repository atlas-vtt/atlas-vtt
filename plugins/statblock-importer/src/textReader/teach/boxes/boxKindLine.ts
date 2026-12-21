import { alignmentParts } from '../../../atlasModel/creatures/creatureValues';
import { sizeField } from '../../../atlasModel/statblocks/presets/presetParts';
import type { StatRecord } from '../../../detect/detectTypes';
import { wordsOf } from '../../../profiles/profileLimits';
import type { FieldHint, ProfileSlot } from '../../../profiles/profileTypes';
import type { SlotLine } from '../../align/readingTypes';
import { readVariant } from '../../align/variantContext';
import { lineShape } from '../../fill/lineShape';
import { plainRules } from '../../profile/bookFacts';
import type { BoxBook } from './boxTypes';

/**
 * The line of each taught kind that says what a creature is (its size, type and alignment), from
 * the statblocks the user boxed or confirmed. No label names it, so the rules leave it to no field
 * unless a pattern of the template reads it; the taught profile binds it as a GM's confirmed line
 * is bound, by a hint the GM's template resolves to its field of that meaning. Of the lines
 * between a name and its stats, the place (look, and how many lines of that look came before)
 * that holds a line in every boxed statblock of the kind, upright, short and without digits, and
 * naming a size or an alignment in each, as the importer's size field and alignment filter know
 * them; that naming tells it from a printed line, so one box is enough. An italic line there is
 * the rules' (a description, or a line a pattern reads). Exactly one such place, else none: a line
 * bound by a guess is read without a doubt. The rule carries the shape most boxed lines have, so a
 * line set otherwise (a printed head in the same look) is read with a doubt.
 */

const TARGET: FieldHint = { label: 'type', type: 'text', meaning: 'creature-type' };
/** A line of size, type and alignment runs to a few words; a sentence is a description. */
const MAX_WORDS = 8;
const SIZES = new Set((sizeField().options ?? []).map((size) => size.toLowerCase()));

function namesKind(text: string): boolean {
  const words = wordsOf(text);
  return words.length <= MAX_WORDS && !/\d/.test(text) && (words.some((word) => SIZES.has(word)) || alignmentParts(text).length > 0);
}

function commonest(values: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function kindLine(each: readonly (readonly SlotLine[])[]): ProfileSlot | null {
  const [first] = each;
  if (!first) return null;
  const places = first.flatMap((slot) => {
    const lines = each.flatMap((slots) => slots.find((line) => line.look === slot.look && line.nth === slot.nth) ?? []);
    return lines.length === each.length && lines.every((line) => !line.italic && namesKind(line.text)) ? [{ slot, lines }] : [];
  });
  const [only] = places;
  if (!only || places.length > 1) return null;
  const shape = commonest(only.lines.map((line) => lineShape(line.text)));
  return { look: only.slot.look, nth: only.slot.nth, target: TARGET, ...(shape === undefined ? {} : { shape }) };
}

/** The kind line of each boxed kind that has one, by detected kind. */
export function kindLines(book: BoxBook, records: readonly StatRecord[]): Map<string, ProfileSlot> {
  const byKind = new Map<string, StatRecord[]>();
  for (const record of records) byKind.set(record.variant, [...(byKind.get(record.variant) ?? []), record]);
  const lines = new Map<string, ProfileSlot>();
  for (const [kind, boxed] of byKind) {
    const line = kindLine(readVariant(book.lines, boxed, plainRules(book.detection)).readings.map((reading) => reading.slots));
    if (line) lines.set(kind, line);
  }
  return lines;
}
