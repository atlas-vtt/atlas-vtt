import type { RollPiece } from '../atlas/atlasDice';
import type { TextLine } from './pageReferences';

/**
 * The rolls in a page's text, by Atlas's own rule for rolls in running text (`dice.rolls`), so a book offers exactly
 * what the installed Atlas's dice tray rolls. A bonus alone (`+4`, `−1`) is a roll too: books print a modifier and
 * expect the game's own dice, which Atlas adds by the book's collection. A roll goes on over a line break only where an
 * operator ends the line ("2d6 +⏎3"). Pure.
 */

export interface PageDiceHit {
  /** The formula Atlas rolls. */
  readonly formula: string;
  /** The roll as the page prints it, wrapped lines joined by a space. */
  readonly text: string;
  /** Character offsets as the page counts them (`from` inclusive, `to` exclusive). */
  readonly from: number;
  readonly to: number;
}

/** Atlas's rule: a text in pieces whose texts put together are the text. */
export type ReadRolls = (text: string) => readonly RollPiece[];

/** An operator at a line's end, which carries its roll onto the next line. */
const CARRIES = /[+\-−][ \t]*$/;
/** Spaces a PDF sets between a number and its operator, which Atlas's rule reads as the plain space they look like. */
const WIDE_SPACES = /[\u00a0\u2000-\u200a\u202f]/g;

/** Page lines joined as one text, and each character's page index (`-1` for a joining break). */
function joined(lines: readonly TextLine[]): { readonly text: string; readonly origin: readonly number[] } {
  let text = '';
  const origin: number[] = [];
  for (const line of lines) {
    if (text) {
      text += CARRIES.test(text) ? ' ' : '\n';
      origin.push(-1);
    }
    text += line.text.replace(WIDE_SPACES, ' ');
    for (let at = 0; at < line.text.length; at++) origin.push(line.first + at);
  }
  return { text, origin };
}

export function pageDice(lines: readonly TextLine[], readRolls: ReadRolls): PageDiceHit[] {
  const { text, origin } = joined(lines);
  const hits: PageDiceHit[] = [];
  let at = 0;
  for (const piece of readRolls(text)) {
    const start = at;
    at += piece.text.length;
    if (piece.formula === null) continue;
    const from = origin[start] ?? -1;
    const last = origin[at - 1] ?? -1;
    if (from >= 0 && last >= from) hits.push({ formula: piece.formula, text: piece.text.replace(/\s+/g, ' '), from, to: last + 1 });
  }
  return hits;
}
