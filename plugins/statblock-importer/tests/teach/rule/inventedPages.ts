import type { PDFFont } from 'pdf-lib';
import { unionAll, type Rect } from '../../../src/geometry/rect';
import type { PageWriter } from '../../fixtures/pdf/pageWriter';
import type { Drafted, Run } from './inventedStatblocks';

/**
 * Invented statblocks drawn on a page: each line's runs one after the other, a run too long for its column going on
 * at the start of the next line, hung as the books hang it, and where each value stands kept as the truth's spots.
 */

export interface Fonts {
  readonly name: PDFFont;
  readonly body: PDFFont;
  readonly label: PDFFont;
}

export const BODY = 9;
export const NAME_SIZE = 15;
const LEADING = BODY * 1.3;
export const COLUMN_WIDTH = 240;
/** A wrapped value's next line starts this far in, as the books hang it. */
const HANG = 6;

interface Piece {
  readonly run: Run;
  readonly text: string;
  readonly x: number;
  readonly row: number;
}

/** The pieces of a line as drawn: each run's words that fit the column, what does not fit on the lines after it. */
function wrapped(line: readonly Run[], fonts: Fonts, x: number): Piece[] {
  const out: Piece[] = [];
  let at = x;
  let row = 0;
  line.forEach((run, index) => {
    const font = run.label ? fonts.label : fonts.body;
    if (run.wraps) [row, at] = [row + 1, x + HANG];
    let start = run.cell !== undefined ? x + run.cell : at + (index > 0 && !run.wraps ? font.widthOfTextAtSize(' ', BODY) : 0);
    let words: string[] = [];
    for (const word of run.text.split(' ')) {
      if (words.length > 0 && start + font.widthOfTextAtSize([...words, word].join(' '), BODY) > x + COLUMN_WIDTH) {
        out.push({ run, text: words.join(' '), x: start, row });
        [row, start, words] = [row + 1, x + HANG, [word]];
      } else words.push(word);
    }
    out.push({ run, text: words.join(' '), x: start, row });
    at = start + font.widthOfTextAtSize(words.join(' '), BODY);
  });
  return out;
}

const rowsOf = (pieces: readonly Piece[]): number => Math.max(...pieces.map((piece) => piece.row)) + 1;

/** Where each part of a run drawn in one piece stands: its words found in the piece's text one after the other. */
function partSpots(piece: Piece, font: PDFFont, at: number): [string, Rect][] {
  let from = 0;
  return (piece.run.parts ?? []).flatMap((part): [string, Rect][] => {
    const index = piece.text.indexOf(part.text, from);
    if (index < 0) return [];
    from = index + part.text.length;
    const x0 = piece.x + font.widthOfTextAtSize(piece.text.slice(0, index), BODY);
    return [[part.key, [x0 - 0.5, at - BODY, x0 + font.widthOfTextAtSize(part.text, BODY) + 0.5, at + BODY * 0.3]]];
  });
}

export interface Drawn {
  readonly spots: Record<string, Rect[]>;
  readonly labels: Record<string, Rect>;
  readonly bottom: number;
}

/** Draws one statblock's lines from `top`; hands back where each value and the label before it stand, and the bottom of its last line. */
export function drawLines(writer: PageWriter, fonts: Fonts, x: number, top: number, draft: Drafted): Drawn {
  const spots: Record<string, Rect[]> = {};
  const labels: Record<string, Rect> = {};
  let baseline = top;
  for (const line of draft.lines) {
    const pieces = wrapped(line, fonts, x);
    let label: Rect | null = null;
    for (const piece of pieces) {
      const at = baseline + LEADING * (piece.row + 1);
      const font = piece.run.label ? fonts.label : fonts.body;
      const end = writer.text(piece.x, at, piece.text, font, BODY);
      const box: Rect = [piece.x - 0.5, at - BODY, end + 0.5, at + BODY * 0.3];
      if (piece.run.label) label = box;
      const placed: [string, Rect][] = [...(piece.run.key ? [[piece.run.key, box] as [string, Rect]] : []), ...partSpots(piece, font, at)];
      for (const [key, rect] of placed) {
        spots[key] = [...(spots[key] ?? []), rect];
        // Only the value right after a label is dragged with it: one further on would take the values between.
        if (label && !labels[key]) labels[key] = label;
        label = null;
      }
    }
    baseline += LEADING * rowsOf(pieces);
  }
  return { spots, labels, bottom: baseline + BODY * 0.3 };
}

export function heightOf(draft: Drafted, fonts: Fonts): number {
  return NAME_SIZE * 1.4 + draft.lines.reduce((sum, line) => sum + LEADING * rowsOf(wrapped(line, fonts, 0)), 0);
}

/** A drag over a value with the label printed before it. */
export function withLabel(spot: readonly Rect[], label: Rect | undefined): Rect[] {
  const [first, ...rest] = spot;
  const joined = first && label ? unionAll([first, label]) : first;
  return joined ? [joined, ...rest] : [...rest];
}
