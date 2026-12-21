import type { FieldKey, FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import type { StatRecord } from '../../../detect/detectTypes';
import type { SpanId } from '../../../pipeline/analysisTypes';
import type { BookMapping, VariantMapping } from '../../model/bookMapping';
import { coerced } from '../../fill/drafts';
import { ownValues, fixedValue, places, samePlace, unbracketed } from './fixedValues';
import { pieceAt, placeIn, spansOf, type Piece } from './fixPieces';
import { boundTo, unbound } from './fixRules';
import type { FixBook, FixLearner, PrefixState, PlacedFix } from './fixTypes';
import { sameText } from '../exampleValues';
import { draggedText, wordsPlace } from './draggedWords';
import { shownThrough, stepCarries } from './ruleCarry';
import { shownFields } from '../../textStatblocks';

/**
 * The learner that carries a fix to every statblock of its kind: fix after fix in the order given, the
 * kind's rules edited where the fixed record's reading says what marks the spot (`fixRules`), and
 * every fix's own value set on its own statblock whatever the rules read; what the rules carry is written
 * only through the gate (`ruleCarry`). Where no rule of the reading marks the spot (the record lacks it, or
 * the statblock has no record), the fix sets its own value only. A typed value, and one shown in words that
 * do not fit the field, set that one value only; a confirmed one keeps the value as its statblock showed it
 * when it was confirmed, so a later fix that reads its statblock otherwise is told (`fixOutcomes`). Pure.
 */

/** The piece holds at least half the selection: a value set over several pieces says no one of them marks its spot. */
function alone(piece: Piece, selected: readonly SpanId[]): boolean {
  const own = new Set(spansOf(piece));
  return selected.filter((span) => own.has(span)).length * 2 >= selected.length;
}

/** Values other fields read from the piece in this record, as the rules before this fix read it. */
function beside(book: FixBook, mapping: BookMapping, record: StatRecord, piece: Piece, key: FieldKey): Record<FieldKey, FieldValue> {
  const own = new Set(spansOf(piece));
  const fields = Object.values(book.read(mapping, record)?.fields ?? {});
  return Object.fromEntries(fields.flatMap((field) => (field.key !== key && field.value !== undefined && typeof field.value !== 'object' && field.sources.length > 0 && field.sources.every((span) => own.has(span)) ? [[field.key, field.value]] : [])));
}

/** The text of the same piece in the kind's other records: the pair of the same label, the slot line of the same look and place, the free text. */
function siblings(book: FixBook, variant: VariantMapping, record: string, piece: Piece): string[] {
  const readings = book.reading.reader.readingsOf(variant)?.readings ?? [];
  return readings.filter((each) => each.record !== record).flatMap((each) => {
    if (piece.kind === 'pair') return each.pairs.filter((pair) => pair.label === piece.pair.label).map((pair) => pair.value).slice(0, 1);
    if (piece.kind === 'slot') return each.slots.filter((slot) => slot.look === piece.slot.look && slot.nth === piece.slot.nth).map((slot) => slot.text);
    if (piece.kind === 'free' && each.free.length > 0) return [each.free.map((free) => free.text).join('\n\n')];
    return [];
  });
}

type Edit = (variant: VariantMapping) => VariantMapping | null;

/** Most values the kind's other statblocks read into `key` do not fit the field: what the rules read there is not that field. */
function misfitInKind(book: FixBook, mapping: BookMapping, record: StatRecord, key: FieldKey): boolean {
  const kind = book.kind(record);
  const fits = book.reading.reader.detection.records.flatMap((other) => {
    if (other.id === record.id || book.kind(other) !== kind) return [];
    const field = book.read(mapping, other)?.fields[key];
    return field?.value === undefined ? [] : [field.status !== 'misfit'];
  });
  return fits.length > 0 && fits.filter((fit) => !fit).length * 2 > fits.length;
}

/**
 * How one fix edits a kind's rules, and the kind it was made on; `null` where it edits none of that
 * kind. A field emptied unbinds what read it only where most of the kind's other statblocks read a
 * value that misfits the field: where they read one that fits, the statblock that prints none is the
 * odd one and keeps its own value.
 */
function ruled(book: FixBook, mapping: BookMapping, placed: PlacedFix): { readonly variant: VariantMapping; readonly edit: Edit } | null {
  const { fix, record } = placed;
  const variant = record ? mapping.variants.find((each) => each.id === record.variant) : undefined;
  const parts = variant ? book.reading.reader.templatePartsOf(variant.templateId) : undefined;
  const reading = record ? book.recordReading(record) : null;
  // A kind the reading passes over teaches the kinds it reads nothing.
  if (!record || !variant || variant.skipped || !parts || !reading || !parts.model.fields.has(fix.key)) return null;
  if (fix.value.kind === 'region') {
    const selection = wordsPlace(book, fix.value.words);
    const value = fixedValue(book, placed);
    const piece = selection ? pieceAt(reading, selection.spans, selection.text, selection.head) : null;
    // The value the kind's rules read where it was shown needs no rule of its own, and one put in its place would read
    // less; the same words under another label or at another place teach that place.
    if (selection && sameText(value ?? undefined, book.read(mapping, record)?.fields[fix.key]?.value) && samePlace(places(book, mapping, record, fix.key, selection).read, piece)) return null;
    if (!selection || !piece || value === undefined || value === null || !alone(piece, selection.spans)) return null;
    const text = unbracketed(book.field(record, fix.key), selection.text);
    const spot = { reading, piece, key: fix.key, value, text, beside: beside(book, mapping, record, piece, fix.key), siblings: siblings(book, variant, record.id, piece), at: placeIn(piece, selection, text) };
    return { variant, edit: (each) => boundTo(each, spot, parts) };
  }
  if (fix.value.kind === 'none') {
    const wrong = book.read(mapping, record)?.fields[fix.key];
    const piece = wrong?.value !== undefined ? pieceAt(reading, wrong.sources, wrong.sourceText) : null;
    return piece && misfitInKind(book, mapping, record, fix.key) ? { variant, edit: (each) => unbound(each, piece, fix.key) } : null;
  }
  return null;
}

/**
 * The mapping with a fix's edit made on its own kind and, where that took, on every other kind read
 * into the same template: detection splits one layout into kinds by small differences (a name set
 * larger), and a label the user bound means the same in all of them. `null` where the own kind took none.
 */
function edited(mapping: BookMapping, own: VariantMapping, edit: Edit): BookMapping | null {
  if (!edit(own)) return null;
  return { variants: mapping.variants.map((each) => (each.templateId === own.templateId ? edit(each) ?? each : each)) };
}

/** A value shown in words its field's type does not take (a scan's poor text layer): it teaches no rule and carries nowhere. */
function misfits(book: FixBook, { fix, record }: PlacedFix): boolean {
  const field = book.field(record, fix.key);
  if (fix.value.kind !== 'region' || !field || field.type === 'entries') return false;
  const text = fix.value.words.map((word) => word.text).join(' ');
  return draggedText(fix.value.words) !== '' && coerced(field, unbracketed(field, text)).misfit !== undefined;
}

/**
 * The value a fix confirmed as its statblock showed it then: as the rules of the fixes before it read it through the
 * gate, in the shape the statblock shows it (`shownFields`); `null`: it confirmed an empty field.
 */
function pinned(book: FixBook, state: PrefixState, fixes: readonly PlacedFix[], { fix, record }: PlacedFix): FieldValue | null {
  const base = record ? book.read(book.mapping, record) : null;
  const result = record && base ? shownThrough(book, record, base, stepCarries(book, fixes, state.steps)) : null;
  return (result ? shownFields(result, book.template(record))[fix.key] : undefined) ?? null;
}

/** The state after fix `index`, from the state after the fixes before it. */
function stepped(book: FixBook, fixes: readonly PlacedFix[], index: number, key: string, state: PrefixState): PrefixState {
  const placed = fixes[index];
  if (!placed) return state;
  if (placed.fix.value.kind === 'right') return { ...state, key, pins: [...state.pins, [index, pinned(book, state, fixes, placed)]] };
  if (misfits(book, placed)) return { ...state, key };
  const rule = ruled(book, state.mapping, placed);
  const next = rule ? edited(state.mapping, rule.variant, rule.edit) : null;
  return next ? { ...state, key, mapping: next, ruled: [...state.ruled, index], steps: [...state.steps, { fix: index, mapping: next }] } : { ...state, key };
}

export const learnFromFixes: FixLearner = (book, fixes) => {
  const keys = fixes.map(({ fix, record }) => JSON.stringify([fix, record?.id ?? null]));
  const kept = book.prefixes?.states ?? [];
  let same = 0;
  while (same < fixes.length && kept[same]?.key === keys[same]) same++;
  const states = kept.slice(0, same);
  let state: PrefixState = states[same - 1] ?? { key: '', mapping: book.mapping, ruled: [], steps: [], pins: [] };
  for (let index = same; index < fixes.length; index++) {
    state = stepped(book, fixes, index, keys[index] ?? '', state);
    states.push(state);
  }
  if (book.prefixes) book.prefixes.states = states;
  return { mapping: state.mapping, values: ownValues(book, fixes, new Map(state.pins)), ruled: new Set(state.ruled), steps: state.steps };
};
