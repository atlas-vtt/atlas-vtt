import {
  bookLine, isFieldKey, isResourceKey, MAX_BOOK_TITLE, MAX_COUNTER, MAX_COUNTERS, MAX_FORMULA, MAX_SHEET_LIST, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS,
  type SheetCounter, type SheetField, type SheetNode, type SheetPair, type SheetRaw, type SheetValue,
} from '../../protocol/index.ts';
import { valuePrompt, type BlockDisplay } from '../../../statblocks/render/blockDisplay';
import { MAX_TRACK_BOXES } from '../../../statblocks/render/values/trackBoxes';
import { metricNumberText } from '../../../statblocks/render/values/blockText';
import { shownTable } from '../../../statblocks/render/values/shownTable';
import { mayAddToRolls, type CountersBlock, type FieldKey, type MetricBlock, type ScoresBlock, type TemplateBlock, type TrackBlock } from '../../../statblocks/model/templateTypes';
import { shownCounterRows, type CounterRow } from '../../../statblocks/values/counterValues';
import { listItems } from '../../../statblocks/values/listText';
import { numericValue } from '../../../statblocks/values/numberText';
import { normalisePairs, pairText } from '../../../statblocks/values/pairValues';
import { valueMisfit } from '../../../statblocks/values/valueFit';
import { valueText } from '../../../statblocks/values/valueText';
import { clippedLine } from './bookTexts.ts';
import { playerAccess } from './playerAccess.ts';
import { sheetFieldOf, type SheetBuild } from './sheetFields.ts';
import { cellRolls, rollableBlock, sheetRoll } from './sheetRolls.ts';
import { valueForPlayers } from './valueForPlayers.ts';

/** The most numbers one Metric holds on a sheet. */
const MAX_METRIC_NUMBERS = 6;

type Look = SheetValue['look'];

/** What a value carries besides its text: its words, pairs or resource, and whether its block rolls its number as a bonus. */
type ValueExtra = Partial<Pick<SheetValue, 'words' | 'pairs' | 'resource'>> & { readonly rollable?: boolean };

/**
 * A value as the sheet shows it, its label and lines cut to what a page takes. A plain value
 * carries what a click on it rolls, where the card's link rolls the whole value (`sheetRoll`).
 */
export function sheetValue(build: SheetBuild, label: string | null | undefined, text: string, look: Look, field: SheetField | null, prompt: string | null, { rollable = false, ...extra }: ValueExtra = {}): SheetValue {
  const roll = look === 'plain' ? sheetRoll(text, rollable, build.shown.namedRolls) : null;
  return {
    label: clippedLine(label, MAX_BOOK_TITLE),
    look,
    text: build.texts.of(text),
    field,
    prompt: clippedLine(prompt, MAX_BOOK_TITLE),
    ...extra,
    ...(roll !== null && { roll }),
  };
}

/** The text a Title, Line or Stat writes, or what stands in for it; a prompt stands where nothing shows. */
export function displayText(display: BlockDisplay): string {
  return display.state === 'prompt' ? '' : display.text?.text ?? '';
}

/**
 * The prompt a block shows where it is empty, else null. A fallback standing in for a value the
 * player may set is that field's prompt: the player sees it while the note holds no value, and may
 * write one over it, as the GM may in the note's panel.
 */
export function promptOf(display: BlockDisplay, field: SheetField | null = null): string | null {
  if (display.state === 'prompt') return display.prompt;
  return display.state === 'fallback' && field !== null ? displayText(display) : null;
}

/** A block's value as one plain text, with its prompt where it is empty; `rollable` where its block rolls its number as a bonus. */
export function plainValue(build: SheetBuild, label: string | null, display: BlockDisplay, field: SheetField | null, rollable = false): SheetValue {
  return sheetValue(build, label, displayText(display), 'plain', field, promptOf(display, field), { rollable });
}

const plainNode = (build: SheetBuild, label: string | null, display: BlockDisplay, field: SheetField | null, rollable = false): SheetNode => ({ k: 'value', value: plainValue(build, label, display, field, rollable) });

/** The resource key a tracked number's value carries, where the sheet holds a value of it; else nothing. */
function trackedResource(build: SheetBuild, key: FieldKey): Pick<SheetValue, 'resource'> {
  const tracked = build.shown.tracked.get(key);
  return tracked && isResourceKey(tracked.key) && build.resources[tracked.key] ? { resource: tracked.key } : {};
}

/** A number field's whole number; null for any other field or value. */
function wholeOf(build: SheetBuild, key: FieldKey): number | null {
  const number = build.shown.fields.get(key)?.type === 'number' ? numericValue(build.shown.reader(key)) : null;
  return number !== null && Number.isInteger(number) ? number : null;
}

/** The whole number a Value shows, as the GM's card adds it (`armableValues`): what its pattern writes where that is one, else its number field's. */
function statNumber(build: SheetBuild, block: Extract<TemplateBlock, { type: 'stat' }>, display: BlockDisplay): number | null {
  const written = block.pattern && display.state === 'value' && display.text ? numericValue(display.text.text) : null;
  return written !== null && Number.isInteger(written) ? written : wholeOf(build, block.field);
}

/** What of a value its player may add to their next roll, where its block has "Add to next roll" (`armableValues`): nothing for a value that is no whole number; pairs each say their own. */
function addsOf(block: TemplateBlock, key: FieldKey, number?: number | null): Pick<SheetValue, 'adds'> {
  if (!mayAddToRolls(block) || block.addsToRolls !== true || number === null || !isFieldKey(key)) return {};
  return { adds: { id: key, ...(number !== undefined && { number }) } };
}

/** The label a block shows its value under: its own, else its field's, else its key. */
export function labelOf(build: SheetBuild, block: { label?: string | undefined; field: string }): string {
  return block.label ?? build.shown.fields.get(block.field)?.label ?? block.field;
}

/** A field's value written as it is, where it is not what its field holds (its type changed). */
function misfitText(build: SheetBuild, key: string): string | null {
  const field = build.shown.fields.get(key);
  const value = build.shown.reader(key);
  return field && valueMisfit(field, value) ? valueText(value) : null;
}

function wordsNode(build: SheetBuild, block: Extract<TemplateBlock, { type: 'tags' }>, display: BlockDisplay, field: SheetField | null): SheetNode {
  const label = block.look === 'comma' ? labelOf(build, block) : block.label ?? null;
  if (display.state !== 'value') return plainNode(build, label, display, field);
  const words = listItems(build.shown.reader(block.field)).slice(0, MAX_SHEET_LIST).flatMap((item) => clippedLine(item, MAX_BOOK_TITLE) ?? []);
  return { k: 'value', value: sheetValue(build, label, words.join(', '), 'words', field, null, { words }) };
}

function pairsNode(build: SheetBuild, block: Extract<TemplateBlock, { type: 'pairs' }>, display: BlockDisplay, field: SheetField | null): SheetNode {
  const label = labelOf(build, block);
  if (display.state !== 'value') return plainNode(build, label, display, field);
  const value = build.shown.reader(block.field);
  const found = normalisePairs(value);
  if (found.length === 0) return { k: 'value', value: sheetValue(build, label, valueText(value), 'plain', field, null) };
  const signed = block.display === 'signed';
  const rollable = rollableBlock(block);
  const pairs = found.slice(0, MAX_SHEET_LIST).flatMap((pair): SheetPair[] => {
    const name = clippedLine(pairText({ key: pair.key, value: '' }, false), MAX_BOOK_TITLE) ?? '';
    const shown = clippedLine(pairText({ key: '', value: pair.value }, signed), MAX_BOOK_TITLE) ?? '';
    const roll = sheetRoll(shown, rollable, build.shown.namedRolls);
    return name === '' && shown === '' ? [] : [{ label: name, value: shown, ...(roll !== null && { roll }) }];
  });
  return { k: 'value', value: { ...sheetValue(build, label, found.map((pair) => pairText(pair, signed)).join(', '), 'pairs', field, null, { pairs }), ...addsOf(block, block.field) } };
}

function metricNode(build: SheetBuild, block: MetricBlock, display: BlockDisplay): SheetNode | null {
  const numbers = block.fields.filter((key) => key !== '' && playerAccess(build.template, key) !== 'hidden').slice(0, MAX_METRIC_NUMBERS);
  const heading = clippedLine(numbers.length > 1 ? block.heading : undefined, MAX_BOOK_TITLE);
  if (display.state === 'fallback') return { k: 'metric', heading, values: [plainValue(build, null, display, null)] };
  const values = numbers.map((key) => {
    const field = sheetFieldOf(build, key);
    const text = metricNumberText(key, build.shown).text;
    const known = build.shown.fields.get(key);
    const label = known?.label ?? key;
    return { ...sheetValue(build, label, text, 'plain', field, text.trim() === '' && field ? valuePrompt(known, label) : null, { rollable: rollableBlock(block), ...trackedResource(build, key) }), ...addsOf(block, key, wholeOf(build, key)) };
  });
  return values.length > 0 ? { k: 'metric', heading, values } : null;
}

function tableNode(build: SheetBuild, block: ScoresBlock, display: BlockDisplay, field: SheetField | null): SheetNode | null {
  const shown = shownTable(block, display, build.shown);
  if (!shown) {
    const text = display.state === 'value' ? misfitText(build, block.field) : displayText(display);
    return text === null ? null : { k: 'value', value: sheetValue(build, labelOf(build, { field: block.field }), text, 'plain', field, promptOf(display)) };
  }
  const fits = shown.grid.rows.length <= MAX_TABLE_ROWS && shown.grid.columns.length <= MAX_TABLE_COLUMNS;
  const texts = (rows: readonly (readonly { text: string }[])[]): string[][] => rows.slice(0, MAX_TABLE_ROWS)
    .map((row) => row.slice(0, MAX_TABLE_COLUMNS).map((cell) => cell.text));
  const cells = (rows: readonly (readonly string[])[]): (string | null)[][] => rows.map((row) => row.map((text) => clippedLine(text, MAX_BOOK_TITLE)));
  const rowTexts = texts(shown.cells);
  const workedTexts = texts(shown.derived.map((row) => row.cells));
  const rows = cells(rowTexts);
  const worked = cells(workedTexts);
  const rollable = rollableBlock(block);
  const rolls = cellRolls(rowTexts, rows, rollable, build.shown.namedRolls);
  const workedRolls = cellRolls(workedTexts, worked, rollable, build.shown.namedRolls);
  const labels = shown.derived.slice(0, MAX_TABLE_ROWS).map((row) => clippedLine(row.label, MAX_BOOK_TITLE) ?? '');
  return {
    // The card names a Table by its columns alone.
    k: 'table',
    label: null,
    columns: shown.grid.columns.slice(0, MAX_TABLE_COLUMNS).map((column, index) => clippedLine(column.name, MAX_BOOK_TITLE) ?? `${index + 1}`),
    rows,
    worked,
    ...(labels.some((label) => label !== '') && { workedLabels: labels }),
    ...(rolls && { rolls }),
    ...(workedRolls && { workedRolls }),
    field: fits ? field : null,
  };
}

function trackNode(build: SheetBuild, block: TrackBlock, display: BlockDisplay, field: SheetField | null): SheetNode | null {
  const label = clippedLine(labelOf(build, block), MAX_BOOK_TITLE);
  if (display.state !== 'value') return plainNode(build, label, display, field);
  const resource = block.resource ?? trackedResource(build, block.field).resource;
  const held = resource !== undefined && isResourceKey(resource) ? build.resources[resource] : undefined;
  const max = numericValue(build.shown.reader(block.field));
  if (held && held.max > 0) {
    // A tracked number counts the way its field says, which its value follows
    const counts = block.resource === undefined ? build.shown.tracked.get(block.field)?.counts ?? block.counts : block.counts;
    return track(block, label, held.current, held.max, resource ?? null, counts);
  }
  // A Track's field is its maximum, which its boxes must never write: it shows where it starts (#522)
  if (max !== null && max > 0) return track(block, label, block.counts === 'down' ? Math.floor(max) : 0, Math.floor(max), null);
  const text = misfitText(build, block.field);
  return text === null ? null : { k: 'value', value: sheetValue(build, label, text, 'plain', field, null) };
}

/** A track as the page draws it: it sets its resource where it shows one, and never its field, which holds its maximum. */
function track(block: TrackBlock, label: string | null, current: number, max: number, resource: string | null, counts = block.counts): SheetNode {
  const look = block.look === 'boxes' && max <= MAX_TRACK_BOXES ? 'boxes' : 'gauge';
  return { k: 'track', label, look, counts, current: Math.max(0, Math.min(current, max)), max, resource, field: null };
}

/** Whether the protocol carries a line exactly as it is written. */
export const carriedLine = (text: string, max: number = MAX_BOOK_TITLE): boolean => bookLine(text, max) === text;

/** A row as the page takes it; null where the protocol cannot carry it as it is (a name, recovery button or formula it would change, too many uses). */
function sheetCounter(row: CounterRow): SheetCounter | null {
  if (!carriedLine(row.name) || (row.reset !== null && !carriedLine(row.reset)) || (row.regain !== null && !carriedLine(row.regain, MAX_FORMULA)) || row.max > MAX_COUNTER) return null;
  return { name: row.name, max: row.max, used: row.used, reset: row.reset, regain: row.regain };
}

const isStoredRow = (value: SheetRaw | undefined): value is { readonly [key: string]: SheetRaw } => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The field with each stored row at the maximum and uses the card shows, where they are not the
 * row's own (a row that takes its template's maximum, changed since): a page builds its edit from
 * these rows, and one sent with the stored maximum would read as the player setting it.
 */
function fieldAsShown(field: SheetField, rows: readonly CounterRow[]): SheetField {
  if (!Array.isArray(field.value)) return field;
  const stored: readonly SheetRaw[] = field.value;
  const value = stored.map((each, index) => {
    const row = rows[index];
    return row && isStoredRow(each) && each.max !== row.max ? { ...each, max: row.max, used: row.used } : each;
  });
  return { ...field, value };
}

/**
 * A Counters block: every row as the note holds it (or the template's preset rows, where it holds
 * none), rows without uses included, so the page writes back the whole list in the note's order.
 * Where the protocol cannot carry the rows exactly (too many, a name it would clean), or the value
 * is no list of counters, the value is shown as written and never changed.
 */
function countersNode(build: SheetBuild, block: CountersBlock, display: BlockDisplay, field: SheetField | null): SheetNode | null {
  const label = clippedLine(labelOf(build, block), MAX_BOOK_TITLE);
  if (display.state === 'fallback') return plainNode(build, label, display, null);
  if (display.state !== 'value') return null;
  const known = build.shown.fields.get(block.field);
  const value = build.shown.reader(block.field);
  const held = known ? shownCounterRows(known, value) : null;
  // The template's preset rows may hold the GM's comments, which a page that writes the rows back would write away
  const rows = held && (valueForPlayers(held, 'a statblock') as CounterRow[]);
  const counters = rows && rows.length <= MAX_COUNTERS ? rows.map(sheetCounter) : null;
  if (!counters?.every((row): row is SheetCounter => row !== null)) return { k: 'value', value: sheetValue(build, label, valueText(value), 'plain', null, null) };
  return { k: 'counters', label, counters, field: field && rows && (rows === held ? fieldAsShown(field, rows) : null) };
}

/**
 * One block of the layout that shows values, as the sheet draws it (`display`: as the card shows
 * it, or the prompt the note's panel shows where it is empty and the player may fill it in). Null
 * for a block the sheet does not draw: a picture, nothing to show.
 */
export function leafNode(build: SheetBuild, block: TemplateBlock, display: BlockDisplay): SheetNode | null {
  switch (block.type) {
    case 'title': case 'line': {
      const key = block.type === 'title' ? block.field : block.fields[0];
      const field = key === undefined ? null : sheetFieldOf(build, key, block);
      return plainNode(build, null, display, field);
    }
    case 'stat': {
      const value = plainValue(build, labelOf(build, block), display, sheetFieldOf(build, block.field, block), rollableBlock(block));
      return { k: 'value', value: { ...value, ...trackedResource(build, block.field), ...(display.state === 'value' && addsOf(block, block.field, statNumber(build, block, display))) } };
    }
    case 'tags': return wordsNode(build, block, display, sheetFieldOf(build, block.field, block));
    case 'pairs': return pairsNode(build, block, display, sheetFieldOf(build, block.field, block));
    case 'metric': return metricNode(build, block, display);
    case 'scores': return tableNode(build, block, display, sheetFieldOf(build, block.field, block));
    case 'track': return trackNode(build, block, display, sheetFieldOf(build, block.field, block));
    case 'counters': return countersNode(build, block, display, sheetFieldOf(build, block.field, block));
    case 'text': {
      const field = block.field === undefined ? null : sheetFieldOf(build, block.field, block);
      const text = display.state === 'value' ? (block.field ? valueText(build.shown.reader(block.field)) : block.text ?? '') : displayText(display);
      return { k: 'value', value: sheetValue(build, block.heading?.trim() || null, text, 'markdown', field, promptOf(display, field)) };
    }
    case 'heading': {
      const text = clippedLine(block.text, MAX_BOOK_TITLE);
      return text === null ? null : { k: 'heading', text, minor: block.level === 'minor' };
    }
    case 'divider': return { k: 'divider' };
    default: return null;
  }
}
