import type { FieldKey, FieldType, FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { norm } from '../../../detect/textNorm';
import type { ValueCut } from '../../fill/valueCut';
import type { RecordReading } from '../../align/readingTypes';
import type { TemplateParts } from '../../align/variantContext';
import { coerced } from '../../fill/drafts';
import { lineShape } from '../../fill/lineShape';
import { valueShape } from '../../align/valueShape';
import type { LabelRule, SlotRule, VariantMapping } from '../../model/bookMapping';
import { fixCut, fixPattern, type CutAt } from './fixPatterns';
import { sameText } from '../exampleValues';
import type { Piece } from './fixPieces';
import { filledBy } from '../../model/ruleFields';

/**
 * A kind's rules edited by one fix, where the reading of the fixed record says what marks the spot:
 * the label before the value, the slot line's look and place, the head of the entries, free text
 * after the stat lines. A value that is the whole piece binds the piece to the field; one inside it
 * binds it through a pattern that reads the piece back into that value (`fixPattern`). A field emptied unbinds the
 * piece the wrong value was read from. A rule a fix made beats the one derived, and a later fix the
 * earlier one; another rule of the same field that the fixed record holds stops reading into it. A
 * rule whose pattern reads several fields stops reading only the one (`drop`). Pure.
 */

const REASON = 'You showed that this fills the field.';

/** The rule no longer filling `key`; `null` where it then fills nothing. */
function without<R extends LabelRule | SlotRule>(rule: R, key: FieldKey): R | null {
  const rest = [...filledBy(rule)].filter((each) => each !== key);
  if (rest.length === 0) return null;
  return rule.reader ? { ...rule, drop: [...(rule.drop ?? []), key], source: 'fix' } : rule;
}

function withLabel(variant: VariantMapping, rule: LabelRule): VariantMapping {
  const known = variant.labels.findIndex((each) => each.label === rule.label);
  const labels = known >= 0 ? variant.labels.map((each, at) => (at === known ? rule : each)) : [...variant.labels, rule];
  return { ...variant, labels };
}

/** The label's rule no longer filling `key`: the field unbound, or its pattern kept for the other fields it reads. */
function labelWithout(rule: LabelRule, key: FieldKey): LabelRule {
  const { reader: _reader, drop: _drop, ...plain } = rule;
  return without(rule, key) ?? { ...plain, field: null, source: 'fix' };
}

function withSlot(variant: VariantMapping, rule: SlotRule): VariantMapping {
  return { ...variant, slots: [...variant.slots.filter((each) => each.look !== rule.look || each.nth !== rule.nth), rule] };
}

/** A slot rule no longer filling `key`: one that splits its line (`tail`) keeps filling the other part. */
function slotWithout(rule: SlotRule, key: FieldKey): SlotRule | null {
  if (rule.reader || !rule.tail) return without(rule, key);
  const { tail, ...own } = rule;
  if (key === tail.field) return own.field ? { ...own, source: 'fix' } : null;
  const { field: _field, shape: _shape, cut: _cut, ...place } = own;
  return { ...place, tail, source: 'fix' };
}

/** The tail of the slot's rule, for a new rule of the field the slot gives the rest of its line, where the words shown hold none of the line's end. */
function keptTail(known: SlotRule | undefined, key: FieldKey, line: string, shown: string): Pick<SlotRule, 'tail'> {
  const tail = known?.field === key ? known.tail : undefined;
  const at = tail ? line.lastIndexOf(tail.after) : -1;
  const end = tail && at >= 0 ? norm(line.slice(at + tail.after.length)) : '';
  return tail && !(end && norm(shown).includes(end)) ? { tail } : {};
}

/** Slot rules no longer filling `key` where `here` says so. */
function slotsWithout(slots: readonly SlotRule[], key: FieldKey, here: (rule: SlotRule) => boolean): SlotRule[] {
  return slots.flatMap((rule) => (here(rule) && filledBy(rule).has(key) ? slotWithout(rule, key) ?? [] : [rule]));
}

/** Every other rule of `key` whose piece the record holds, set to fill nothing. */
function alone(variant: VariantMapping, reading: RecordReading, key: FieldKey, kept: Piece): VariantMapping {
  const labels = new Set(reading.pairs.map((pair) => pair.label));
  const slots = new Set(reading.slots.map((slot) => `${slot.look}#${slot.nth}`));
  const keptLabel = kept.kind === 'pair' ? kept.pair.label : null;
  const keptSlot = kept.kind === 'slot' ? `${kept.slot.look}#${kept.slot.nth}` : null;
  return {
    ...variant,
    labels: variant.labels.map((rule) => (filledBy(rule).has(key) && rule.label !== keptLabel && labels.has(rule.label) ? labelWithout(rule, key) : rule)),
    slots: slotsWithout(variant.slots, key, (rule) => `${rule.look}#${rule.nth}` !== keptSlot && slots.has(`${rule.look}#${rule.nth}`)),
  };
}


/** What a window leaves out of a text beyond its own marks. */
function leftOut(text: string, cut: ValueCut): string {
  const printed = norm(text);
  const start = cut.before ? printed.indexOf(cut.before) : 0;
  if (start < 0) return '';
  const rest = printed.slice(start + cut.before.length);
  const end = cut.after ? rest.indexOf(cut.after) : -1;
  return `${printed.slice(0, start)} ${end >= 0 ? rest.slice(end + cut.after.length) : ''}`.trim();
}

const COUNTED: ReadonlySet<FieldType> = new Set(['number', 'rating', 'dice']);

/**
 * A window over a text its rule fills the field with whole cuts off, in most of the kind's other
 * statblocks, words that field held there (a fix narrowing "keen nose, sees in mist" to its first
 * part): what the user showed is this statblock's value, not the kind's. A number, a rating
 * or dice take the number they start with, so a window drops nothing of theirs.
 */
function narrows(known: LabelRule | SlotRule | undefined, key: FieldKey, type: FieldType | undefined, cut: ValueCut, siblings: readonly string[]): boolean {
  if (!known || known.field !== key || known.reader || known.cut || (type && COUNTED.has(type))) return false;
  return siblings.filter((text) => leftOut(text, cut) !== '').length * 2 > siblings.length;
}

/** How long a text is and whether it holds more than one sentence (`valueShape` without its ending). */
function form(text: string): string {
  const head = valueShape(text).split('|')[0] ?? '';
  return `${head.slice(0, 1)}${head.endsWith('S') ? 'S' : ''}`;
}

/**
 * The free text after the stat lines holds the field in the kind's other statblocks as it does here: most of those that
 * print some are as long and hold as many sentences as the value shown. Elsewhere that text is another part (prose under
 * a statblock whose own free text was a list of attacks), which binding it would carry into the field everywhere.
 */
function freeAlike(text: string, siblings: readonly string[]): boolean {
  return siblings.filter((each) => form(each) === form(text)).length * 2 >= siblings.length;
}

function whole(parts: TemplateParts, key: FieldKey, printed: string, value: FieldValue, text: string): boolean {
  return sameText(printed, text) || sameText(coerced(parts.model.fields.get(key), printed).value, value);
}

/** Where a fix showed a value: the fixed record's reading, the piece of it the value stands in, and what the pattern for part of a piece needs. */
export interface FixSpot {
  readonly reading: RecordReading;
  readonly piece: Piece;
  readonly key: FieldKey;
  readonly value: FieldValue;
  /** The text of the words dragged over. */
  readonly text: string;
  /** Values other fields read from the same piece of this record. */
  readonly beside: Readonly<Record<FieldKey, FieldValue>>;
  /** The same piece's text in the kind's other records. */
  readonly siblings: readonly string[];
  /** Where `text` starts in the piece's text (`CutAt`); `null` where that cannot be told. */
  readonly at: CutAt | null;
}

/** The kind's rules with the piece read into the spot's field as its value; `null` where no rule reads it so. */
export function boundTo(variant: VariantMapping, spot: FixSpot, parts: TemplateParts): VariantMapping | null {
  const { reading, piece, key, value, text } = spot;
  const field = parts.model.fields.get(key);
  const pattern = (printed: string): string | null => fixPattern(printed, key, typeof value === 'object' ? text : value, spot.beside, spot.siblings, parts, spot.at);
  let next: VariantMapping | null = null;
  if (piece.kind === 'pair') {
    const { pair } = piece;
    const rule: LabelRule = { label: pair.label, printed: pair.printed, field: key, score: 1, reason: REASON, source: 'fix' };
    const bare = field?.type === 'entries' || whole(parts, key, pair.value, value, text);
    const reader = bare ? null : pattern(pair.value);
    const found = bare || reader ? null : fixCut(pair.value, text, spot.siblings, field?.type, spot.at);
    const cut = found && !narrows(variant.labels.find((each) => each.label === pair.label), key, field?.type, found, spot.siblings) ? found : null;
    if (bare || reader || cut) next = withLabel(variant, reader ? { ...rule, reader } : cut ? { ...rule, cut } : rule);
  } else if (piece.kind === 'slot') {
    const { slot } = piece;
    const known = variant.slots.find((each) => each.look === slot.look && each.nth === slot.nth);
    const tail = keptTail(known, key, slot.text, text);
    if (whole(parts, key, slot.text, value, text)) next = withSlot(variant, { look: slot.look, nth: slot.nth, field: key, shape: lineShape(slot.text), ...tail, source: 'fix' });
    else {
      const reader = pattern(slot.text);
      const found = reader ? null : fixCut(slot.text, text, spot.siblings, field?.type, spot.at);
      const cut = found && !narrows(known, key, field?.type, found, spot.siblings) ? found : null;
      if (reader) next = withSlot(variant, { look: slot.look, nth: slot.nth, reader, source: 'fix' });
      else if (cut) next = withSlot(variant, { look: slot.look, nth: slot.nth, field: key, cut, ...tail, source: 'fix' });
    }
  } else if (piece.kind === 'entry' && field?.type === 'entries') {
    const { head } = piece.entry;
    next = { ...variant, entries: [...variant.entries.filter((rule) => rule.head !== head), { head, field: key, source: 'fix' }] };
  } else if (piece.kind === 'free' && (field?.type === 'markdown' || field?.type === 'text') && freeAlike(text, spot.siblings)) {
    next = { ...variant, freeText: { field: key, bullet: piece.free.bullet, source: 'fix' } };
  }
  return next ? alone(next, reading, key, piece) : null;
}

/** The kind's rules with the piece the wrong value of `key` was read from unbound; `null` where no rule of the kind read it. */
export function unbound(variant: VariantMapping, piece: Piece, key: FieldKey): VariantMapping | null {
  if (piece.kind === 'pair') {
    const rule = variant.labels.find((each) => each.label === piece.pair.label);
    return rule && filledBy(rule).has(key) ? withLabel(variant, labelWithout(rule, key)) : null;
  }
  if (piece.kind === 'slot') {
    const here = (rule: SlotRule): boolean => rule.look === piece.slot.look && rule.nth === piece.slot.nth;
    return variant.slots.some((rule) => here(rule) && filledBy(rule).has(key)) ? { ...variant, slots: slotsWithout(variant.slots, key, here) } : null;
  }
  if (piece.kind === 'entry') {
    const { head } = piece.entry;
    return variant.entries.some((rule) => rule.head === head && rule.field === key) ? { ...variant, entries: variant.entries.map((rule) => (rule.head === head ? { ...rule, field: null, source: 'fix' } : rule)) } : null;
  }
  return variant.freeText?.field === key ? { ...variant, freeText: null } : null;
}
