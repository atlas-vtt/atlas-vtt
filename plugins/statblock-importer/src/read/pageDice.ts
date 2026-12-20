import type { RollPiece } from '../atlas/atlasDice';
import type { TextLine } from './pageReferences';

/**
 * The rolls in a page's text, by Atlas's own rule for rolls in running text (`dice.rolls`), so a book offers exactly
 * what the installed Atlas's dice tray rolls. A page is not a statblock: a bonus alone (`+4`, `−1`) rolls only after an
 * attack label (`ATK: +4`), since a book's pages are full of bonuses that are no roll ("+2 to AC"). A roll goes on over
 * a line break only where an operator ends the line ("2d6 +⏎3"). Pure.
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
const ATTACK_LABEL = /^(?:ATK|Attack)[ \t]*:/i;
/** A die in a formula Atlas gave, once its labels and side word are gone: `2d6`, `d%`, `3dF`. */
const DIE = /d(?:\d|%|f)/i;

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

/** Whether a formula throws dice, rather than adding a bonus to the game's dice (`+4`). */
function throwsDice(formula: string): boolean {
  return DIE.test(formula.replace(/\[[^\]]*\]/g, '').replace(/[ \t]+(?:adv|dis)$/i, ''));
}

export function pageDice(lines: readonly TextLine[], readRolls: ReadRolls): PageDiceHit[] {
  const { text, origin } = joined(lines);
  const hits: PageDiceHit[] = [];
  let at = 0;
  for (const piece of readRolls(text)) {
    const start = at;
    at += piece.text.length;
    if (piece.formula === null || !(throwsDice(piece.formula) || ATTACK_LABEL.test(piece.text))) continue;
    const from = origin[start] ?? -1;
    const last = origin[at - 1] ?? -1;
    if (from >= 0 && last >= from) hits.push({ formula: piece.formula, text: piece.text.replace(/\s+/g, ' '), from, to: last + 1 });
  }
  return hits;
}
