import type { RollPiece } from '../atlas/atlasDice';
import { rectHeight, type Rect } from '../geometry/rect';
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

type DiceLine = TextLine & { readonly box?: Rect };

/** Separate runs of one printed row can split a bonus. A different row or a distant column cannot complete it. */
function adjacent(left: Rect | undefined, right: Rect | undefined): boolean {
  if (!left || !right) return false;
  const height = Math.min(rectHeight(left), rectHeight(right));
  const gap = right[0] - left[2];
  return gap >= 0 && gap <= height * 1.5 && Math.abs(left[1] - right[1]) < height * 0.5;
}

const LIST = /\b(?:saving[ \t]+throws|skills)\b/i;
// The sign follows a name, never the first page of a range ("Skills on pages 6 – 16").
const BONUS = /(?<=\p{L}[ \t]{1,6})[+\-−–][ \t]*\d[ \t]*\d(?=[ \t]*(?:[,;]|\.(?!\d)|$))/gu;
const DISTANCE = /^\s*(?:feet|foot|ft)\b/i;

/** Compact the bonuses in a list while preserving each digit's page offset through any spaces MuPDF supplied. */
function compactBonuses(chars: string[], start: number): void {
  for (const match of chars.slice(start).join('').matchAll(BONUS)) {
    const sign = start + match.index;
    if (chars[sign] === '–') chars[sign] = '-';
    for (let i = sign + 1; i < sign + match[0].length; i++) {
      if (chars[i] === ' ' || chars[i] === '\t') chars[i] = '';
    }
  }
}

/** Join only neighbouring runs of a save or skill list before asking Atlas to read the page. */
function joined(lines: readonly DiceLine[]): { readonly text: string; readonly origin: readonly number[] } {
  const chars: string[] = [];
  const origin: number[] = [];
  let listStart: number | null = null;
  let previous: Rect | undefined;
  for (const line of lines) {
    if (listStart !== null && !adjacent(previous, line.box)) {
      compactBonuses(chars, listStart);
      listStart = null;
    }
    if (chars.length) {
      chars.push(listStart === null ? '\n' : ' ');
      origin.push(-1);
    }
    const run = line.text.replace(WIDE_SPACES, ' ');
    if (listStart === null && LIST.test(run)) listStart = chars.length;
    for (let at = 0; at < run.length; at++) {
      chars.push(run.charAt(at));
      origin.push(line.first + at);
    }
    previous = line.box;
  }
  if (listStart !== null) compactBonuses(chars, listStart);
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
    if (/^[+-]\d+$/.test(piece.formula) && DISTANCE.test(text.slice(at))) continue;
    const from = origin[start] ?? -1;
    const last = origin[at - 1] ?? -1;
    if (from >= 0 && last >= from) hits.push({ formula: piece.formula, text: piece.text.replace(/\s+/g, ' '), from, to: last + 1 });
  }
  return hits;
}
