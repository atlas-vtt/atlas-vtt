import type { FieldValue } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { BookLine } from '../../src/detect/detectTypes';
import type { Rect } from '../../src/geometry/rect';
import { layOutTextBook, type LaidOutBook } from '../../src/textReader/readTextBook';
import type { NoPlace } from '../../src/textReader/teach/fixes/draggedWords';
import type { DraggedWord } from '../../src/textReader/teach/fixes/fixTypes';
import type { PageContent } from '../../src/source/pdfTypes';
import { handPage, type HandRun } from '../support/handPage';

/**
 * Pages of five invented statblocks written by hand as MuPDF hands a page over, for what the standard fonts cannot
 * draw and for raw spans set exactly where a case needs them. The first statblock's
 * words are dragged; the screen would box them by their glyphs, as here.
 */

export interface HandPiece {
  readonly text: string;
  /** `HAND_FONTS`: 0 regular, 1 bold, 2 a symbol font. */
  readonly font?: number;
  readonly size?: number;
  /** Points from the page's left edge, in place of following the piece before. */
  readonly x?: number;
  readonly invisible?: boolean;
}

export interface HandCase {
  readonly name: string;
  /** The line statblock `at` prints after its stat lines, or under its name (`underName`); the first is the one dragged on. */
  readonly line: (at: number) => readonly HandPiece[];
  readonly underName?: true;
  /** The dragged words of the first statblock's line: each the `nth` time (from 0) its text stands in the piece at `piece`. */
  readonly dragged: readonly { readonly piece: number; readonly text: string; readonly nth?: number }[];
  readonly key: string;
  readonly place: { readonly from: string } | { readonly none: NoPlace };
  readonly value: FieldValue;
  readonly truth: (at: number) => FieldValue;
  readonly decoy: (at: number) => FieldValue;
  /** The drag carries its place to the kind: the others take what they print where it stands in the first. */
  readonly carries?: true;
}

export interface HandCasePage {
  readonly lines: readonly BookLine[];
  readonly laidOut: LaidOutBook;
  readonly words: readonly DraggedWord[];
}

const NAMES = ['Mire Toad', 'Bog Lurker', 'Fen Wisp', 'Ash Moth', 'Salt Giant'];

/** The box of the glyphs of `run` from character `from` (by code point) on, `count` of them. */
function glyphsBox(content: PageContent, run: number, from: number, count: number): Rect {
  const span = content.spans[run];
  const at = (glyph: number): number => ((span?.charStart ?? 0) + glyph) * 8;
  const quads = content.quads;
  return [quads[at(from)] ?? 0, quads[at(from) + 1] ?? 0, quads[at(from + count - 1) + 6] ?? 0, quads[at(from + count - 1) + 7] ?? 0];
}

export async function handCasePage(spec: HandCase): Promise<HandCasePage> {
  const runs: HandRun[] = [];
  const caseRuns: number[] = [];
  const put = (baseline: number, pieces: readonly HandPiece[], own = false): void => {
    let x = 60;
    for (const piece of pieces) {
      const size = piece.size ?? 10;
      if (own) caseRuns.push(runs.length);
      runs.push({ text: piece.text, x: piece.x ?? x, baseline, size, font: piece.font ?? 0, ...(piece.invisible ? { invisible: true } : {}) });
      if (!piece.invisible) x = (piece.x ?? x) + ([...piece.text].length * size) / 2;
    }
  };
  NAMES.forEach((name, at) => {
    const y = 60 + at * 100;
    const below = spec.underName ? 14 : 0;
    put(y, [{ text: name, font: 1, size: 14 }]);
    if (spec.underName) put(y + 16, spec.line(at), at === 0);
    put(y + 18 + below, [{ text: 'Armor Class', font: 1 }, { text: ` ${12 + at}` }]);
    put(y + 32 + below, [{ text: 'Hit Points', font: 1 }, { text: ` ${20 + at} (4d8 + 4)` }]);
    put(y + 46 + below, [{ text: 'Speed', font: 1 }, { text: ' 30 ft.' }]);
    if (!spec.underName) put(y + 60, spec.line(at), at === 0);
  });
  const content = handPage(runs);
  const laidOut = await layOutTextBook({ count: 1, read: (page, use) => use(page === 0 ? content : handPage([], page)) }, { profiles: [], skip: [] }, () => Promise.resolve());
  const words = spec.dragged.map(({ piece, text, nth = 0 }) => {
    const run = caseRuns[piece] ?? -1;
    const chars = [...(runs[run]?.text ?? '')];
    const starts = chars.flatMap((_char, from) => (chars.slice(from, from + [...text].length).join('') === text ? [from] : []));
    const from = starts[nth];
    if (from === undefined) throw new Error(`${spec.name}: piece ${piece} holds no "${text}"`);
    return { text, page: 0, line: 0, rect: glyphsBox(content, run, from, [...text].length) };
  });
  return { lines: laidOut.lines, laidOut, words };
}

export const HAND_CASES: readonly HandCase[] = [
  {
    name: 'review 12, 2: an invisible span under the blank of a span that small capitals were joined to',
    line: (at) => (at === 0
      ? [{ text: 'Alertness:', font: 1 }, { text: ' 1              , T' }, { text: 'MP 15 ', size: 7, x: 120, invisible: true }, { text: 'MP 15', size: 7 }]
      : [{ text: 'Alertness:', font: 1 }, { text: ` ${at + 1}, T` }, { text: `MP ${20 + at}`, size: 7 }]),
    dragged: [{ piece: 2, text: '15' }], key: 'initiative', place: { none: 'unplaced' }, value: 15, truth: (at) => at + 1, decoy: (at) => 20 + at,
  },
  {
    name: 'review 13: a value twice in a pair\'s value, the second dragged',
    line: (at) => [{ text: 'Alertness:', font: 1 }, { text: at === 0 ? ' 15 (mire), TMP 15' : ` ${at + 1} (mire), TMP ${20 + at}` }],
    dragged: [{ piece: 1, text: '15', nth: 1 }], key: 'initiative', place: { from: '15' }, value: 15, truth: (at) => (at === 0 ? 15 : 20 + at), decoy: (at) => (at === 0 ? 15 : at + 1), carries: true,
  },
  {
    name: 'review 13: a value twice in a pair\'s value, the first dragged',
    line: (at) => [{ text: 'Alertness:', font: 1 }, { text: at === 0 ? ' 15 (mire), TMP 15' : ` ${at + 1} (mire), TMP ${20 + at}` }],
    dragged: [{ piece: 1, text: '15' }], key: 'initiative', place: { from: '15' }, value: 15, truth: (at) => (at === 0 ? 15 : at + 1), decoy: (at) => (at === 0 ? 15 : 20 + at),
  },
  {
    name: 'review 13: a value twice in a pair\'s value with other text around each',
    line: (at) => [{ text: 'Guard', font: 1 }, { text: at === 0 ? ' 13, touch 13' : ` ${10 + at}, touch ${20 + at}` }],
    dragged: [{ piece: 1, text: '13', nth: 1 }], key: 'initiative', place: { from: '13' }, value: 13, truth: (at) => (at === 0 ? 13 : 20 + at), decoy: (at) => (at === 0 ? 13 : 10 + at), carries: true,
  },
  {
    name: 'review 13: a value twice in a slot line, the second dragged',
    line: (at) => [{ text: at === 0 ? 'Tiny ooze 12 12' : `Tiny ooze ${2 + at} ${6 + at}`, size: 9 }], underName: true,
    dragged: [{ piece: 0, text: '12', nth: 1 }], key: 'initiative', place: { from: '12' }, value: 12, truth: (at) => (at === 0 ? 12 : 6 + at), decoy: (at) => (at === 0 ? 12 : 2 + at),
  },
  {
    name: 'review 13: a value twice in a slot line set apart by a mark, the first dragged',
    line: (at) => [{ text: at === 0 ? 'Tiny ooze 12 / 12' : `Tiny ooze ${2 + at} / ${6 + at}`, size: 9 }], underName: true,
    dragged: [{ piece: 0, text: '12' }], key: 'initiative', place: { from: '12' }, value: 12, truth: (at) => (at === 0 ? 12 : 2 + at), decoy: (at) => (at === 0 ? 12 : 6 + at),
  },
  {
    name: 'review 13: a value twice in a slot line with other text around each, the second dragged',
    line: (at) => [{ text: at === 0 ? 'Tiny ooze 12, kin 12' : `Tiny ooze ${2 + at}, kin ${6 + at}`, size: 9 }], underName: true,
    dragged: [{ piece: 0, text: '12', nth: 1 }], key: 'initiative', place: { from: '12' }, value: 12, truth: (at) => (at === 0 ? 12 : 6 + at), decoy: (at) => (at === 0 ? 12 : 2 + at),
  },
];
