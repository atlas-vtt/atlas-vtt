import { readStatblock, type StatblockReading } from '../../src/scan/fiveE/readStatblock';
import type { LayerWord, OcrLine, OcrWord, ReadContext, Rect, ScanLook, ScanPart, TextLook } from '../../src/scan/scanTypes';

/**
 * Statblocks written by hand for the scan reader's tests, laid out as a recogniser reports a box: one
 * column 900 pixels wide, lines 50 pixels apart, every word read with confidence unless a line says
 * otherwise, and the embedded layer's words where a line gives them. `houndWith` is a whole statblock
 * of the 2024 layout in which a test replaces the lines it is about; every statblock is invented.
 */

const WIDTH = 900;
const LEFT = 100;
const TOP = 200;
const PITCH = 50;
const LETTER = 14;

/** The cells of a table row, each with the share of the column's width it is centred at. */
export type Cells = readonly (readonly [string, number])[];

/** A recognised line, with what a test is about. */
export interface FixtureLine {
  readonly text: string | Cells;
  /** The embedded layer's text at the line's height, its words where ours stand while they are as many. */
  readonly layer?: string;
  /** How sure the recogniser was of each word (92 unless given); one number for every word, or one each. */
  readonly confidence?: number | readonly number[];
  /** Pixels the line begins right of the column's margin. */
  readonly indent?: number;
}

/** A line, or a number: the extra space in pixels above the line that follows. */
export type LineSpec = string | Cells | FixtureLine | number;

function word(text: string, x0: number, y0: number, confidence: number): OcrWord {
  return { text, confidence, x0, y0, x1: x0 + text.length * LETTER, y1: y0 + 30 };
}

function wordsOf(line: FixtureLine, y0: number): OcrWord[] {
  const sure = (at: number): number => (typeof line.confidence === 'number' ? line.confidence : line.confidence?.[at] ?? 92);
  if (typeof line.text !== 'string') return line.text.map(([text, share], at) => word(text, LEFT + share * WIDTH - (text.length * LETTER) / 2, y0, sure(at)));
  let x = LEFT + (line.indent ?? 0);
  return line.text.split(' ').filter(Boolean).map((text, at) => {
    const placed = word(text, x, y0, sure(at));
    x = placed.x1 + LETTER;
    return placed;
  });
}

function layerOf(text: string, ours: readonly OcrWord[], y0: number, indent: number): LayerWord[] {
  const words = text.split(' ').filter(Boolean);
  if (words.length === ours.length) return words.map((each, at) => ({ text: each, x0: ours[at]?.x0 ?? 0, y0, x1: ours[at]?.x1 ?? 0, y1: y0 + 30 }));
  let x = LEFT + indent;
  return words.map((each) => {
    const placed = { text: each, x0: x, y0, x1: x + each.length * LETTER, y1: y0 + 30 };
    x = placed.x1 + LETTER;
    return placed;
  });
}

function asLine(spec: string | Cells | FixtureLine): FixtureLine {
  return typeof spec === 'string' || Array.isArray(spec) ? { text: spec as string | Cells } : spec as FixtureLine;
}

/** The column of a box with these lines. */
export function columnOf(lines: readonly LineSpec[]): ScanPart {
  const ocr: OcrLine[] = [];
  const layer: LayerWord[] = [];
  let y = TOP;
  for (const spec of lines) {
    if (typeof spec === 'number') {
      y += spec;
      continue;
    }
    const line = asLine(spec);
    const words = wordsOf(line, y);
    const first = words[0];
    const last = words[words.length - 1];
    if (first && last) ocr.push({ text: words.map((each) => each.text).join(' '), x0: first.x0, y0: y, x1: last.x1, y1: y + 30, baseline: y + 30, words });
    if (line.layer !== undefined) layer.push(...layerOf(line.layer, words, y, line.indent ?? 0));
    y += PITCH;
  }
  return { role: 'column', rect: { x0: LEFT, y0: TOP - 20, x1: LEFT + WIDTH, y1: y }, ocr, layer };
}

/** An ability: its tag, score, modifier and save as the row prints them. */
export type AbilityCell = readonly [string, string, string, string];

/** A row of the ability table: three abilities, each with its score, modifier and save under the heading's columns. */
export function abilityRow(cells: readonly AbilityCell[]): Cells {
  return cells.flatMap(([tag, score, mod, save], group): (readonly [string, number])[] => {
    const at = group * 0.335;
    return [[tag, 0.05 + at], [score, 0.125 + at], [mod, 0.185 + at], [save, 0.262 + at]];
  });
}

export const TABLE_HEADING: Cells = [0, 1, 2].flatMap((group): (readonly [string, number])[] => [['MOD', 0.185 + group * 0.335], ['SAVE', 0.262 + group * 0.335]]);

/** The parts of a whole statblock, each written as lines; a test replaces the parts it is about. */
export interface HoundParts {
  readonly name: readonly LineSpec[];
  readonly type: readonly LineSpec[];
  readonly armor: readonly LineSpec[];
  readonly hp: readonly LineSpec[];
  readonly speed: readonly LineSpec[];
  readonly table: readonly LineSpec[];
  readonly labels: readonly LineSpec[];
  readonly body: readonly LineSpec[];
}

export const STRENGTH_ROW: readonly AbilityCell[] = [['STR', '14', '+2', '+2'], ['DEX', '14', '+2', '+2'], ['CON', '12', '+1', '+1']];
export const INTELLECT_ROW: readonly AbilityCell[] = [['INT', '3', '-4', '-4'], ['WIS', '11', '+0', '+0'], ['CHA', '6', '-2', '-2']];

/** The statblock every part of which agrees with itself: a challenge rating of 1/4, so a proficiency bonus of 2. */
export const HOUND: HoundParts = {
  name: ['MARSH HOUND'],
  type: ['Medium Beast, Unaligned'],
  armor: ['AC 13 Initiative +2 (12)'],
  hp: ['HP 11 (2d8 + 2)'],
  speed: ['Speed 40 ft., Swim 20 ft.'],
  table: [TABLE_HEADING, abilityRow(STRENGTH_ROW), abilityRow(INTELLECT_ROW)],
  labels: ['Skills Perception +2, Stealth +4', 'Senses Passive Perception 12', 'Languages None', 'CR 1/4 (XP 50; PB +2)'],
  body: [
    30, 'TRAITS', 15,
    'Keen Smell. The hound has Advantage on any check that relies on smell.',
    30, 'ACTIONS', 15,
    'Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.',
  ],
};

/** The hound's column with some of its parts written otherwise. */
export function houndWith(parts: Partial<HoundParts> = {}): ScanPart {
  const whole = { ...HOUND, ...parts };
  return columnOf([...whole.name, ...whole.type, ...whole.armor, ...whole.hp, ...whole.speed, ...whole.table, ...whole.labels, ...whole.body]);
}

/** The recognised words whose middle lies inside a place, as one text. */
export function readAt(parts: readonly ScanPart[], place: Rect): string {
  return parts.flatMap((part) => part.ocr.flatMap((line) => line.words)).filter((each) => {
    const x = (each.x0 + each.x1) / 2;
    const y = (each.y0 + each.y1) / 2;
    return x >= place.x0 && x <= place.x1 && y >= place.y0 && y <= place.y1;
  }).map((each) => each.text).join(' ');
}

/** What a test answers a second look with: the words read first at its place, and its kind. */
export type LookAnswer = (asked: { readonly read: string; readonly kind?: TextLook }) => string;

/**
 * The statblock read again with the second looks a scan would take where the first reading wants
 * them, each reading what `answer` says (an empty text: the look read nothing).
 */
export function readLookedAt(parts: readonly ScanPart[], answer: LookAnswer, context: ReadContext = {}): StatblockReading & { readonly asked: readonly { readonly read: string; readonly kind?: TextLook }[] } {
  const { wanted } = readStatblock(parts, context);
  const asked = wanted.map((place) => ({ read: readAt(parts, place), ...(place.kind ? { kind: place.kind } : {}) }));
  const looks: ScanLook[] = wanted.map((place, at) => ({ rect: { x0: place.x0, y0: place.y0, x1: place.x1, y1: place.y1 }, text: answer(asked[at] ?? { read: '' }), ...(place.kind ? { kind: place.kind } : {}) }));
  const looked = parts.map((part, index) => (index === 0 ? { ...part, looks: [...(part.looks ?? []), ...looks] } : part));
  return { ...readStatblock(looked, context), asked };
}
