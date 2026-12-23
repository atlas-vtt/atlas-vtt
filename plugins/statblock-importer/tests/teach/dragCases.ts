import type { FieldValue } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { NoPlace } from '../../src/textReader/teach/fixes/draggedWords';
import type { DraggedWord } from '../../src/textReader/teach/fixes/fixTypes';
import { pageWords } from '../../src/ui/scan/book/pointWords';
import { dragPage, type DragPage, type Piece, type PlacedLine } from '../support/dragPage';

/**
 * The pages the reviews of the place check built, each a page of five invented statblocks drawn in the standard fonts
 * and read through MuPDF as the plugin reads it: the first statblock's words are dragged, and a look-alike of them
 * stands where the earlier checks took it for theirs. A statblock prints a name, three stat lines, then its case's lines.
 */

export interface CaseLine {
  readonly pieces: readonly Piece[];
  /** Points below the line before; 14 by default. */
  readonly step?: number;
}

export interface DragCase {
  readonly name: string;
  /** What statblock `at` of the five prints after its stat lines; the first is the one dragged on. */
  readonly lines: (at: number) => readonly CaseLine[];
  /** The words of the first statblock dragged over, by their text on the page's text layer and their case line (the first by default); `x` picks one of two alike. */
  readonly dragged: readonly { readonly text: string; readonly line?: number; readonly x?: number }[];
  readonly key: string;
  /** Where the words truly stand, as their line's text from them on; or why they have no place. */
  readonly place: { readonly from: string } | { readonly none: NoPlace };
  /** The value the drag sets on the first statblock. */
  readonly value: FieldValue;
  /** What statblock `at` prints where the words stand in the first, and what it prints where the look-alike stands. */
  readonly truth: (at: number) => FieldValue;
  readonly decoy: (at: number) => FieldValue;
}

export interface CasePage {
  readonly page: DragPage;
  readonly words: readonly DraggedWord[];
}

const NAMES = ['Mire Toad', 'Bog Lurker', 'Fen Wisp', 'Ash Moth', 'Salt Giant'];

export async function casePage(spec: DragCase): Promise<CasePage> {
  const lines: PlacedLine[] = [];
  const baselines: number[] = [];
  let y = 60;
  const put = (pieces: readonly Piece[], step: number): void => {
    lines.push({ baseline: y, pieces });
    y += step;
  };
  NAMES.forEach((name, at) => {
    put([{ text: name, font: 'bold', size: 14 }], 18);
    put([{ text: 'Armor Class', font: 'bold' }, { text: ` ${12 + at}` }], 14);
    put([{ text: 'Hit Points', font: 'bold' }, { text: ` ${20 + at} (4d8 + 4)` }], 14);
    put([{ text: 'Speed', font: 'bold' }, { text: ' 30 ft.' }], 14);
    spec.lines(at).forEach((line, index) => {
      if (index > 0) y += (line.step ?? 14) - 14;
      if (at === 0) baselines.push(y);
      put(line.pieces, 14);
    });
    y += 16;
  });
  const page = await dragPage(lines);
  const layer = pageWords(page.layer);
  const words = spec.dragged.map(({ text, line = 0, x }) => {
    // A word's middle lies about at the middle of its letters, three points over its baseline, where no line set taller reaches it.
    const off = (word: (typeof layer)[number]): number => Math.abs((word.rect[1] + word.rect[3]) / 2 - ((baselines[line] ?? 0) - 3)) + Math.abs(word.rect[0] - (x ?? word.rect[0]));
    const [word] = layer.filter((each) => each.text === text).sort((a, b) => off(a) - off(b));
    if (!word || off(word) > 6) throw new Error(`${spec.name}: the layer sets no "${text}" on the first statblock's case line ${line}`);
    return { ...word, page: 0 };
  });
  return { page, words };
}

const minus = (text: string): Piece[] => [{ text: '−', font: 'symbol' }, { text }];
const sign = (at: number, symbol: string, plain: string): Piece[] => (at === 0 ? minus(symbol) : [{ text: plain }]);
/** A bold bullet set large at a line's end, which lifts the line's box over the line above. */
const BADGE: Piece = { text: '•', font: 'bold', size: 22, gap: 4 };

export const CASES: readonly DragCase[] = [
  {
    name: 'review 9, 2A: a symbol minus, and "-2" after another label further along the line',
    lines: (at) => [{ pieces: [{ text: 'Alertness: ' }, ...sign(at, '2', `+${at + 1}`), { text: ` | Reflex: ${at === 0 ? '-2' : 10 + at}` }] }],
    dragged: [{ text: '−2' }], key: 'initiative', place: { none: 'unsaid' }, value: -2, truth: (at) => at + 1, decoy: (at) => 10 + at,
  },
  {
    name: 'review 9, 2B: the line below holds the same text and a badge that lifts its box over the words',
    lines: (at) => [{ pieces: [{ text: `Alertness: ${at === 0 ? 15 : at + 1}` }] }, { pieces: [{ text: `Awareness: ${at === 0 ? 15 : 20 + at}` }, BADGE], step: 13 }],
    dragged: [{ text: '15' }], key: 'initiative', place: { from: '15' }, value: 15, truth: (at) => (at === 0 ? 15 : at + 1), decoy: (at) => (at === 0 ? 15 : 20 + at),
  },
  {
    name: 'review 10: a table gap before a symbol minus',
    lines: (at) => [{ pieces: [{ text: 'Alertness:' }, ...sign(at, '2', `+${at + 1}`).map((piece, index) => (index === 0 ? { ...piece, gap: 18 } : piece)), { text: ` | Reflex: ${at === 0 ? '-2' : 10 + at}` }] }],
    dragged: [{ text: '−2' }], key: 'initiative', place: { none: 'unsaid' }, value: -2, truth: (at) => at + 1, decoy: (at) => 10 + at,
  },
  {
    name: 'review 10: two labels ending alike over twelve characters',
    lines: (at) => [{ pieces: [{ text: 'Base Defense Rating: ' }, ...sign(at, '2', `+${at + 1}`), { text: ` | Lair Defense Rating: ${at === 0 ? '-2' : 20 + at}` }] }],
    dragged: [{ text: '−2' }], key: 'initiative', place: { none: 'unsaid' }, value: -2, truth: (at) => at + 1, decoy: (at) => 20 + at,
  },
  {
    name: 'review 10: a plain number before a symbol bullet, the same number ending a line that reaches up over it',
    lines: (at) => [{ pieces: [{ text: 'Alertness:' }, { text: `${at === 0 ? 15 : at + 1} `, gap: 18 }, { text: '•', font: 'symbol' }, { text: ' Guard: 10' }] }, { pieces: [{ text: `Reflex: ${at === 0 ? 15 : 30 + at}` }, BADGE], step: 13 }],
    dragged: [{ text: '15' }], key: 'initiative', place: { from: '15 Guard: 10' }, value: 15, truth: (at) => (at === 0 ? 15 : at + 1), decoy: (at) => (at === 0 ? 15 : 30 + at),
  },
  {
    name: 'review 10: the same label twice, the first value with a symbol sign',
    lines: (at) => [{ pieces: [{ text: 'Reach: ' }, ...sign(at, '5', `+${at + 1}`), { text: ` | Reach: ${at === 0 ? '-5' : 40 + at}` }] }],
    dragged: [{ text: '−5' }], key: 'initiative', place: { none: 'unsaid' }, value: -5, truth: (at) => at + 1, decoy: (at) => 40 + at,
  },
  {
    name: 'review 11, 1A: a word alone on its layer line, a line below reaching over it',
    lines: (at) => [{ pieces: [{ text: 'Alertness:' }, ...sign(at, '2', `+${at + 1}`).map((piece, index) => (index === 0 ? { ...piece, gap: 22 } : piece)), { text: 'Guard: 10', gap: 22 }] }, { pieces: [{ text: `Reflex: ${at === 0 ? '-2' : 10 + at} | Tempo: 9` }, BADGE], step: 13 }],
    dragged: [{ text: '−2' }], key: 'initiative', place: { none: 'unsaid' }, value: -2, truth: (at) => at + 1, decoy: (at) => 10 + at,
  },
  {
    name: 'review 11, 1B: a label that ends as another line\'s label',
    lines: (at) => [{ pieces: [{ text: 'Base Defense Rating: ' }, ...sign(at, '2', `+${at + 1}`), { text: ' | Guard: 10' }] }, { pieces: [{ text: `Rating: ${at === 0 ? '-2' : 20 + at} | Guard: 10` }, BADGE], step: 13 }],
    dragged: [{ text: '−2' }], key: 'initiative', place: { none: 'unsaid' }, value: -2, truth: (at) => at + 1, decoy: (at) => 20 + at,
  },
  {
    name: 'review 11, 1C: labels alike over 24 characters',
    lines: (at) => [{ pieces: [{ text: 'North Castle Defense Rating: ' }, ...sign(at, '2', `+${at + 1}`)] }, { pieces: [{ text: `South Castle Defense Rating: ${at === 0 ? '-2' : 30 + at}` }, BADGE], step: 13 }],
    dragged: [{ text: '−2' }], key: 'initiative', place: { none: 'unsaid' }, value: -2, truth: (at) => at + 1, decoy: (at) => 30 + at,
  },
  {
    name: 'review 11, 1D: a table gap in plain Helvetica',
    lines: (at) => [
      { pieces: [{ text: 'Sight:' }, { text: at === 0 ? 'Darkvision' : 'Truesight', gap: 22 }, { text: String(at === 0 ? 60 : 30 + 10 * at), gap: 8 }, { text: 'End: 1', gap: 22 }] },
      { pieces: [{ text: `Aura: ${at === 0 ? 'Darkvision 60' : `Blindsight ${90 + 10 * at}`}` }, BADGE], step: 13 },
    ],
    dragged: [{ text: 'Darkvision' }, { text: '60' }], key: 'senses', place: { from: 'Darkvision 60 End: 1' }, value: 'Darkvision 60',
    truth: (at) => (at === 0 ? 'Darkvision 60' : `Truesight ${30 + 10 * at}`), decoy: (at) => (at === 0 ? 'Darkvision 60' : `Blindsight ${90 + 10 * at}`),
  },
  {
    name: 'review 11, 1E: invisible text over visible text',
    lines: (at) => [{ pieces: [{ text: 'Alertness:' }, { text: at === 0 ? '-2' : `+${at + 1}`, x: 130, invisible: true }, { text: `Reflex: ${at === 0 ? '-2' : 40 + at} | Tempo: 9`, x: 110 }] }],
    dragged: [{ text: '-2', x: 130 }], key: 'initiative', place: { none: 'spelling' }, value: -2, truth: (at) => at + 1, decoy: (at) => 40 + at,
  },
  {
    name: 'review 12, 1: a tall bullet set after the words lifts their layer line over the line above, which prints the same value',
    lines: (at) => [
      { pieces: [{ text: 'Focus:', font: 'bold' }, { text: ` ${at === 0 ? 15 : 20 + at}` }] },
      { pieces: [{ text: 'Grace:', font: 'bold' }, { text: ` ${at === 0 ? 15 : at + 1}` }, { text: '•', font: 'bold', size: 30, gap: 8 }], step: 13 },
    ],
    dragged: [{ text: '15', line: 1 }], key: 'initiative', place: { from: '15 •' }, value: 15, truth: (at) => (at === 0 ? 15 : at + 1), decoy: (at) => (at === 0 ? 15 : 20 + at),
  },
];
