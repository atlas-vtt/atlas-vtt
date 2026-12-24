import type { FieldValue, TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import type { StatRecord } from '../../../detect/detectTypes';
import { coerced } from '../../fill/drafts';
import { qualifies, typedLead } from '../../fill/typedValues';
import type { BookMapping } from '../../model/bookMapping';
import type { FixBook, FixLearner, PlacedFix, SetValue } from './fixTypes';
import { sameText } from '../exampleValues';
import { pieceAt, spansOf, textOf, type Piece } from './fixPieces';
import { FIVE_E_TEMPLATE_ID, inShape } from '../../../scanJob/fiveEValues';
import { draggedText, wordsPlace, type Selection } from './draggedWords';
import { normKey } from '../../../detect/textNorm';
import { namedField } from './ruleCarry';

/**
 * The value a fix gives its own statblock, read as the field's type: the words dragged over, nothing, or what was
 * typed. Entries are taken as the record's reading split them where the words stand, or as their lines open with
 * lead-ins where that gives more of them, else as typed: one entry per line, its name up to the first full stop. Pure.
 */

function entry(field: TemplateField | undefined, name: string, desc: string): FieldValue {
  return { [field?.entry?.nameKey ?? 'name']: name, [field?.entry?.textKey ?? 'desc']: desc };
}

function typedEntries(field: TemplateField | undefined, text: string): FieldValue {
  return text.split(/\n/).map((line) => line.trim()).filter((line) => line !== '').map((line) => {
    const stop = /^([^.]{1,80})\.\s+(.*)$/.exec(line);
    return stop ? entry(field, stop[1] ?? '', stop[2] ?? '') : entry(field, line, '');
  });
}

/** The text inside brackets that hold all of `text`, where the field's type takes it and not the brackets ("(31)" for a number); else `text`. */
export function unbracketed(field: TemplateField | undefined, text: string): string {
  const inner = /^\s*\((.+)\)\s*$/su.exec(text)?.[1];
  return inner !== undefined && coerced(field, text).misfit !== undefined && coerced(field, inner).misfit === undefined ? inner : text;
}

/**
 * Text as a field of its type, and why it does not fit where it does not; `undefined` where nothing is left of it. A
 * number, rating or dice printed with a note after it ("+2 (17)") is the value at its start, as the reader settles one it
 * read, unless the note changes what it means; one in brackets alone ("(31)", dragged after the dice it is the average
 * of) is the value inside them. What words a user points at mean for a field, to the learner and to the screen alike.
 */
export function typedRead(field: TemplateField | undefined, text: string): { readonly value: FieldValue | undefined; readonly misfit?: string } {
  if (field?.type === 'entries') return { value: typedEntries(field, text) };
  const read = coerced(field, unbracketed(field, text));
  const lead = field && read.misfit ? typedLead(field, text) : null;
  return lead && (lead.parted || !qualifies(lead.rest)) ? { value: lead.value } : read;
}

export function typedValue(field: TemplateField | undefined, text: string): FieldValue | undefined {
  return typedRead(field, text).value;
}

/** The record's entries the words hold most of. */
function selectedEntries(book: FixBook, record: StatRecord | null, field: TemplateField | undefined, selection: Selection): FieldValue | undefined {
  const reading = record ? book.recordReading(record) : null;
  const chosen = new Set(selection.spans);
  const entries = (reading?.entries ?? []).filter((each) => each.spans.filter((span) => chosen.has(span)).length * 2 > each.spans.length);
  return entries.length > 0 ? entries.map((each) => entry(field, each.name, each.desc)) : undefined;
}

/** Entries as the words' lines set them: each opening with a lead-in starts one, its name the lead-in without its closing mark. */
function rowEntries(field: TemplateField | undefined, selection: Selection): FieldValue | undefined {
  const items: { name: string; desc: string }[] = [];
  for (const row of selection.rows) {
    const last = items[items.length - 1];
    if (row.lead && row.text.startsWith(row.lead)) items.push({ name: row.lead.replace(/[.:]+$/, '').trim(), desc: row.text.slice(row.lead.length).trim() });
    else if (last) last.desc = `${last.desc} ${row.text}`.trim();
    else return undefined;
  }
  return items.length > 0 ? items.map((item) => entry(field, item.name, item.desc)) : undefined;
}

/** `text` without the label printed before a value at its start, a colon after it included. */
function withoutLabel(text: string, label: string): string {
  const lower = text.toLowerCase();
  const printed = label.toLowerCase();
  if (!lower.startsWith(printed)) return text;
  const rest = /^\s*:?\s+/.exec(text.slice(printed.length));
  return rest ? text.slice(printed.length + rest[0].length).trim() : text;
}

/** The same place of a record's reading: the same label pair, slot line, entry or free text. */
export function samePlace(a: Piece | null, b: Piece | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'pair' && b.kind === 'pair') return a.pair.label === b.pair.label && a.pair.spans.join() === b.pair.spans.join();
  if (a.kind === 'slot' && b.kind === 'slot') return a.slot.look === b.slot.look && a.slot.nth === b.slot.nth;
  return JSON.stringify(spansOf(a)) === JSON.stringify(spansOf(b));
}

/** Where dragged words stand: the piece of the record's reading they stand in; and where `mapping` read the value of `key` from. */
export function places(book: FixBook, mapping: BookMapping, record: StatRecord | null, key: string, selection: Selection): { readonly selected: Piece | null; readonly read: Piece | null } {
  const reading = record ? book.recordReading(record) : null;
  const read = record ? book.read(mapping, record)?.fields[key] : undefined;
  return {
    selected: reading ? pieceAt(reading, selection.spans, selection.text, selection.head) : null,
    read: reading && read && read.value !== undefined && read.sources.length > 0 ? pieceAt(reading, read.sources, read.sourceText) : null,
  };
}

/**
 * The words dragged over as a value: without the label the book prints before them (a drag over a value often takes
 * its label too, a colon after it included) and without a separator after them (a word is taken with its comma or
 * semicolon). A drag over exactly the place the importer shows for the value read (the piece it was read from) means
 * that value; a drag over other words means those words. Where the words are not found in the book's lines
 * (`selection` is `null`), they are the value as they are.
 */
function selectedValue(book: FixBook, record: StatRecord | null, field: TemplateField | undefined, key: string, taken: string, selection: Selection | null): FieldValue | undefined {
  if (!selection) return typedValue(field, taken);
  const read = record ? book.read(book.mapping, record)?.fields[key] : undefined;
  const { selected, read: place } = places(book, book.mapping, record, key, selection);
  // The label: the one of the pair the words stand in, else a run set apart opening the line where the drag starts; taken
  // off where it is the label the value was read under, ends in a colon, is one the book prints as a label (over values
  // in more than one statblock of the kind, "Threat 2"), or names the field. Words set apart in one statblock only may
  // as well open the value ("Mossy hide -1").
  const lead = selection.rows[0]?.lead ?? null;
  const recurs = (printed: string): boolean => book.reading.reader.detection.labels.lead.includes(normKey(printed)) || (record !== null && book.labelRecords(record, normKey(printed.replace(/:$/, ''))) > 1);
  const labelled = (printed: string): boolean => printed.endsWith(':') || recurs(printed) || namedField(book, record, printed) === key;
  const paired = selected?.kind === 'pair' && withoutLabel(taken, selected.pair.printed) !== taken && (samePlace(place, selected) || labelled(selected.pair.printed)) ? selected.pair.printed : null;
  const label = paired ?? (lead !== null && labelled(lead) && taken.length > lead.length ? lead.replace(/:$/, '') : null);
  const text = label ? withoutLabel(taken, label) : taken;
  const shown = read?.value !== undefined && place !== null && samePlace(place, selected) && (sameText(text, textOf(place)) || sameText(text, read.sourceText));
  return shown ? read.value : typedValue(field, text);
}

/** A value a fix sets, in the shape the statblocks of its template show values (`inShape`). */
function inItsShape(book: FixBook, record: StatRecord | null, key: string, value: FieldValue | null | undefined): FieldValue | null | undefined {
  return value !== null && value !== undefined && book.template(record) === FIVE_E_TEMPLATE_ID ? (inShape(key, value) as FieldValue) : value;
}

/** `undefined` where the fix sets no value: it says the value read is right, or it holds no words. */
export function fixedValue(book: FixBook, placed: PlacedFix): FieldValue | null | undefined {
  return inItsShape(book, placed.record, placed.fix.key, valueOfFix(book, placed));
}

function valueOfFix(book: FixBook, { fix, record }: PlacedFix): FieldValue | null | undefined {
  const field = book.field(record, fix.key);
  const { value } = fix;
  if (value.kind === 'right') return undefined;
  if (value.kind === 'none') return null;
  if (value.kind === 'typed') return typedValue(field, value.text) ?? null;
  const taken = draggedText(value.words);
  if (taken === '') return undefined;
  const selection = wordsPlace(book, value.words);
  if (field?.type === 'entries') {
    const read = selection ? selectedEntries(book, record, field, selection) : undefined;
    const rows = selection ? rowEntries(field, selection) : undefined;
    const count = (value: FieldValue | undefined): number => (Array.isArray(value) ? value.length : 0);
    return (count(rows) > count(read) ? rows : read) ?? typedValue(field, taken);
  }
  return selectedValue(book, record, field, fix.key, taken, selection);
}

/** Each fix's value on its own statblock; a value confirmed as read takes what `pins` holds for its fix (`null`: confirmed empty), else none. */
export function ownValues(book: FixBook, fixes: readonly PlacedFix[], pins: ReadonlyMap<number, FieldValue | null> = new Map()): SetValue[] {
  return fixes.flatMap((placed, fix) => {
    const value = placed.fix.value.kind === 'right' ? pins.get(fix) : fixedValue(book, placed);
    return value === undefined ? [] : [{ statblock: placed.fix.statblock, key: placed.fix.key, value, fix }];
  });
}

/** The baseline learner: a fix sets its own value and nothing else, as an edit of that statblock does. */
export const fixOneByOne: FixLearner = (book, fixes) => ({ mapping: book.mapping, values: ownValues(book, fixes), ruled: new Set(), steps: [] });
