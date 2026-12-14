/**
 * Where statblock text holds dice notation and bare bonuses, and the formula
 * each rolls, as the card's roll links (`statblockDiceLinks.ts`) and a
 * player's sheet read them. The rule is `tools/textRolls.ts`.
 */

import { rollPieces, type RollReading } from '../tools/textRolls';

export { toRollFormula } from '../tools/textRolls';

/** How a card reads its own text: its table calls roll on its template's lookup tables. Any other text reads none. */
export const STATBLOCK_TEXT: RollReading = { tables: true };

/** Splits text into plain and dice segments: what renderers build their own nodes from, and what the card links. */
export function splitDiceSegments(text: string, reading: RollReading = {}): Array<{ text: string; dice: boolean }> {
  return rollPieces(text, reading).map((piece) => ({ text: piece.text, dice: piece.formula !== null }));
}
