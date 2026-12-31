import type { RollPiece } from '../atlas/atlasDice';
import { rectHeight, rectWidth, type Rect } from '../geometry/rect';
import { charRect } from './readerGeometry';
import type { TextLine } from './pageReferences';

/**
 * The rolls in a page's text, by Atlas's own rule for rolls in running text (`dice.rolls`), so the installed Atlas
 * decides which formulas its dice tray can roll. A bonus alone (`+4`, `−1`) is a roll too: books print a modifier and
 * expect the game's own dice, which Atlas adds by the book's collection. A roll goes on over a line break only where an
 * operator ends the line ("2d6 +⏎3"). Pure.
 */

export interface PageDiceHit {
  /** The formula Atlas rolls. */
  readonly formula: string;
  /** The text Atlas read, wrapped lines joined by a space. */
  readonly text: string;
  /** Character offsets as the page counts them (`from` inclusive, `to` exclusive). */
  readonly from: number;
  readonly to: number;
}

/** Atlas's rule: a text in pieces whose texts put together are the text. */
export type ReadRolls = (text: string) => readonly RollPiece[];

/** An operator at a line's end, which carries its roll onto the next line. */
const CARRIES = /([+\-−][ \t]*)\n/g;
/** Spaces a PDF sets between a number and its operator, which Atlas's rule reads as the plain space they look like. */
const WIDE_SPACES = /[\u00a0\u2000-\u200a\u202f]/g;

type DiceLine = TextLine & { readonly boxes?: readonly number[] };
const DISTANCE = /^[ \t]*(?:feet|foot|ft)\b/i;

/** Measure gaps after words, excluding spaces inside numbers and after signs. */
function wordSpace({ text, boxes }: DiceLine): number {
  if (!boxes) return 0;
  const gaps: number[] = [];
  for (const word of text.matchAll(/\p{L}\s+(?=\S)/gu)) {
    const gap = charRect({ boxes }, word.index + word[0].length)[0] - charRect({ boxes }, word.index)[2];
    if (gap > 0) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? 0;
}

/** Kerning can overlap glyphs slightly. Reject other columns, superscripts and ordinary word spaces. */
function tight(left: Rect, right: Rect, space: number): boolean {
  const height = Math.min(rectHeight(left), rectHeight(right));
  const gap = right[0] - left[2];
  return space > 0 && height > 0 && height >= 0.8 * Math.max(rectHeight(left), rectHeight(right))
    && Math.abs(left[3] - right[3]) < height * 0.15
    && gap >= -0.25 * Math.min(rectWidth(left), rectWidth(right)) && gap < Math.min(space / 2, height / 10);
}

/** MuPDF can put a space or a run break inside a printed bonus. Keep page offsets for its underline. */
function joined(lines: readonly DiceLine[]): { readonly text: string; readonly origin: readonly number[] } {
  const chars: string[] = [];
  const origin: number[] = [];
  for (const line of lines) {
    if (chars.length) {
      chars.push('\n');
      origin.push(-1);
    }
    const run = line.text.replace(WIDE_SPACES, ' ');
    for (let at = 0; at < run.length; at++) {
      chars.push(run.charAt(at));
      origin.push(line.first + at);
    }
  }

  let row = 0;
  function glyph(at: number): { box: Rect; line: DiceLine } | null {
    const index = origin[at];
    if (index === undefined || index < 0) return null;
    while ((lines[row + 1]?.first ?? Infinity) <= index) row++;
    const line = lines[row];
    if (!line?.boxes || line.boxes.length !== line.text.length * 4) return null;
    return { box: charRect({ boxes: line.boxes }, index - line.first), line };
  }
  for (const match of chars.join('').matchAll(/[+\-−](\s*)\d\s*\d(?![\p{L}\p{N}_]|\.\d)/gu)) {
    if (match[0].length === 3) continue;
    const start = match.index;
    const middle = start + 1 + (match[1]?.length ?? 0);
    const end = start + match[0].length - 1;
    const sign = glyph(start);
    const tens = glyph(middle);
    const ones = glyph(end);
    if (!sign || !tens || !ones) continue;
    const space = wordSpace(sign.line);
    if (!tight(sign.box, tens.box, space) || !tight(tens.box, ones.box, space)) continue;
    let next = end + 1;
    while (/\s/.test(chars[next] ?? '')) next++;
    const third = /\d/.test(chars[next] ?? '') ? glyph(next) : null;
    if (third && tight(ones.box, third.box, space)) {
      // Atlas can still read the first digit alone. A roll cannot end partway through the printed number.
      origin[middle] = -1;
      continue;
    }
    for (let i = start + 1; i < end; i++) {
      if (i !== middle) chars[i] = '';
    }
  }
  return { text: chars.join('').replace(CARRIES, '$1 '), origin: origin.filter((_, i) => chars[i] !== '') };
}

export function pageDice(lines: readonly DiceLine[], readRolls: ReadRolls): PageDiceHit[] {
  const { text, origin } = joined(lines);
  const hits: PageDiceHit[] = [];
  let at = 0;
  for (const piece of readRolls(text)) {
    const start = at;
    at += piece.text.length;
    if (piece.formula === null) continue;
    // Atlas also accepts an entire page as a formula. Its sign can then stand apart from the number.
    if (/^[+-]\d+$/.test(piece.formula) && (/^(?:[+\-−]\s+\d|–)/.test(piece.text) || DISTANCE.test(text.slice(at)))) continue;
    const from = origin[start] ?? -1;
    const last = origin[at - 1] ?? -1;
    if (from >= 0 && last >= from) hits.push({ formula: piece.formula, text: piece.text.replace(/\s+/g, ' '), from, to: last + 1 });
  }
  return hits;
}
