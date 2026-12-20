import { callOf, isRecord } from './apiShape';

/** Options handed to Atlas when rolling a dice formula from a book. */
export interface DiceRollOptions {
  /** Label shown on the roll card (e.g. book title). */
  readonly label?: string;
  /** Optional subtitle / ability name. */
  readonly abilityName?: string;
  /** Optional advantage or disadvantage side. */
  readonly advantage?: 'advantage' | 'disadvantage';
  /** The window document the roll came from, so a pop-out window shows the roll card when no map is visible there. */
  readonly document?: Document;
}

/**
 * Atlas's dice roller, as far as the reader calls it (API 0.3, newer Atlases only): rolls a formula and shows its
 * card. Read by shape; `null` from an Atlas without it.
 */
export interface AtlasDice {
  readonly roll: (formula: string, options?: DiceRollOptions) => boolean;
}

/** Atlas's dice roller; `null` where Atlas has none. */
export function diceOf(api: unknown): AtlasDice | null {
  if (!isRecord(api)) return null;
  const roll = callOf(api.dice, 'roll');
  return roll ? { roll: (formula, options) => (options !== undefined ? roll(formula, options) : roll(formula)) === true } : null;
}
