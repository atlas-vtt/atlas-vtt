import type { FieldKey } from '../../../atlasModel/statblocks/model/templateTypes';
import type { StatRecord } from '../../../detect/detectTypes';
import type { FieldCandidate, RecordResult } from '../../fill/fillTypes';
import type { BookMapping, VariantMapping } from '../../model/bookMapping';
import { filledBy } from '../../model/ruleFields';
import { gatedResult, type RuleCarry } from './carryGate';
import { pieceAt, type Piece } from './fixPieces';
import { wordsPlace } from './draggedWords';
import { nameScore, SYNONYM } from '../../align/fieldLexicon';
import { normKey } from '../../../detect/textNorm';
import type { FixBook, FixLearning, PlacedFix, RuleStep } from './fixTypes';

/**
 * Every record read with the rules the fixes taught, each fix's carry passed through the gate (`gatedResult`) in the
 * fixes' order against the record as it showed before that fix: the field the fix's rule carries to the record's kind
 * shows as its rules read it where it passes, everything else as it showed. A kind is the template its records are
 * read into, as the fixes carry it. Pure.
 */

/** Whether `place` of a record fills `key` under `variant`'s rules; `null` where no rule names the place. */
function fills(variant: VariantMapping, place: Piece, key: FieldKey): boolean | null {
  if (place.kind === 'pair') {
    const rule = variant.labels.find((each) => each.label === place.pair.label);
    return rule ? filledBy(rule).has(key) : null;
  }
  if (place.kind === 'slot') {
    const rules = variant.slots.filter((each) => each.look === place.slot.look && each.nth === place.slot.nth);
    return rules.length > 0 ? rules.some((rule) => filledBy(rule).has(key)) : null;
  }
  if (place.kind === 'entry') {
    const rule = variant.entries.find((each) => each.head === place.entry.head);
    return rule ? rule.field === key : null;
  }
  return variant.freeText ? variant.freeText.field === key : null;
}

/** Where a place stands in every record of a kind: a label, a slot line's look and place, an entry's head, the free text. */
function placeKey(place: Piece): string {
  if (place.kind === 'pair') return `pair:${place.pair.label}`;
  if (place.kind === 'slot') return `slot:${place.slot.look}#${place.slot.nth}`;
  return place.kind === 'entry' ? `entry:${place.entry.head ?? ''}` : 'free';
}

/** Where a fix showed its field: the place of its record's reading its words stand in ('none': it said the field holds nothing). */
function shownAt(book: FixBook, { fix, record }: PlacedFix): string {
  if (fix.value.kind === 'none') return 'none';
  const reading = record ? book.recordReading(record) : null;
  const selection = fix.value.kind === 'region' ? wordsPlace(book, fix.value.words) : null;
  const place = reading && selection ? pieceAt(reading, selection.spans, selection.text, selection.head) : null;
  return place ? placeKey(place) : '';
}

/** The field of `record`'s template a printed label names, by the template's words for its fields; `null` for none. */
export function namedField(book: FixBook, record: StatRecord | null, printed: string): FieldKey | null {
  const template = book.template(record);
  const lexicon = template ? book.reading.reader.templatePartsOf(template)?.lexicon : undefined;
  let best: FieldKey | null = null;
  let most = SYNONYM;
  for (const [key, words] of lexicon ?? []) {
    const score = nameScore(printed, words);
    if (score >= most) [best, most] = [key, score];
  }
  return best;
}

/** A label the book prints (`labels`) stands among the words of `text`: a value holding it runs on over the value that label names. */
export function holdsLabel(labels: ReadonlySet<string>, text: string): boolean {
  const words = normKey(text).split(' ');
  return words.some((word, at) => labels.has(word) || labels.has(`${word} ${words[at + 1] ?? ''}`.trim()));
}

/** A fix whose rules carry its field, the rules after it, and where it showed the field (`shownAt`), worked out once for every record. */
export interface StepCarry {
  readonly fix: number;
  readonly placed: PlacedFix;
  readonly mapping: BookMapping;
  readonly shown: string;
}

/** The carry of each fix that changed the rules, in the fixes' order. */
export function stepCarries(book: FixBook, fixes: readonly PlacedFix[], steps: readonly RuleStep[]): StepCarry[] {
  return steps.flatMap((step) => {
    const placed = fixes[step.fix];
    return placed ? [{ fix: step.fix, placed, mapping: step.mapping, shown: shownAt(book, placed) }] : [];
  });
}

/**
 * How one fix's rules carry to a record: its field; a value read there before came from a place the fix's rules no
 * longer read into the field, the fix having shown it elsewhere; a value read now stands under a label that names
 * another field, or holds one the book prints.
 */
function carryOf(book: FixBook, record: StatRecord, { placed, mapping, shown }: StepCarry, named: (printed: string) => FieldKey | null, labels: ReadonlySet<string>): RuleCarry {
  const reading = book.recordReading(record);
  const variant = mapping.variants.find((each) => each.id === record.variant);
  const placeOf = (read: FieldCandidate): Piece | null => (reading && read.sources.length > 0 ? pieceAt(reading, read.sources, read.sourceText) : null);
  return {
    keys: new Set([placed.fix.key]),
    unbound: (key, held) => {
      const place = placeOf(held);
      return place !== null && variant !== undefined && placeKey(place) !== shown && fills(variant, place, key) === false;
    },
    misnamed: (key, read) => {
      const place = placeOf(read);
      const field = place?.kind === 'pair' ? named(place.pair.printed) : null;
      return (field !== null && field !== key) || holdsLabel(labels, read.sourceText);
    },
  };
}

/** `namedField` for one record's template, each label worked out once. */
function namesIn(book: FixBook, record: StatRecord | null): (printed: string) => FieldKey | null {
  const known = new Map<string, FieldKey | null>();
  return (printed) => {
    if (!known.has(printed)) known.set(printed, namedField(book, record, printed));
    return known.get(printed) ?? null;
  };
}

/** The labels the book prints, as `holdsLabel` looks them up. */
export const bookLabels = (book: FixBook): ReadonlySet<string> => new Set(book.reading.reader.detection.labels.lead);

/**
 * One record as it shows through the fixes' rules: from its reading before them (`base`), each fix's carry passed
 * through the gate in the fixes' order; `reached` hears of each fix whose carry changed its field here.
 */
export function shownThrough(book: FixBook, record: StatRecord, base: RecordResult, carries: readonly StepCarry[], reached?: (fix: number) => void, labels: ReadonlySet<string> = bookLabels(book)): RecordResult {
  const named = namesIn(book, record);
  let shown = base;
  for (const carry of carries) {
    const read = book.kind(carry.placed.record) === book.kind(record) ? book.read(carry.mapping, record) : null;
    if (!read) continue;
    const next = gatedResult(shown, read, carryOf(book, record, carry, named, labels));
    const key = carry.placed.fix.key;
    if (JSON.stringify(next.fields[key]?.value ?? null) !== JSON.stringify(shown.fields[key]?.value ?? null)) reached?.(carry.fix);
    shown = next;
  }
  return shown;
}

/**
 * Every record as it shows through the fixes' rules (`shownThrough`), from `base`, every record read with the rules the
 * boxes taught; and the fixes (by index) whose carry changed their field in a record other than their own.
 */
export function rulesCarried(book: FixBook, base: ReadonlyMap<string, RecordResult>, fixes: readonly PlacedFix[], learnt: FixLearning): { readonly results: Map<string, RecordResult>; readonly reached: Set<number> } {
  const carries = stepCarries(book, fixes, learnt.steps);
  const kinds = new Set(carries.map((carry) => book.kind(carry.placed.record)));
  const records = new Map(book.reading.reader.detection.records.map((record) => [record.id, record]));
  const labels = bookLabels(book);
  const reached = new Set<number>();
  const results = new Map([...base].map(([id, read]) => {
    const record = records.get(id);
    const heard = (fix: number): void => {
      if (fixes[fix]?.record?.id !== id) reached.add(fix);
    };
    return [id, record && kinds.has(book.kind(record)) ? shownThrough(book, record, read, carries, heard, labels) : read];
  }));
  return { results, reached };
}
