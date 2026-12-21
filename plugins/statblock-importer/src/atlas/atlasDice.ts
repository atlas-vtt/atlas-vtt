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
  /** The book's collection, whose dice a bare bonus (`+6`) rolls with where it has its own; an Atlas that knows no such option ignores it. */
  readonly collectionId?: string;
}

/** A piece of a text as Atlas reads rolls in it: words (`formula` null), or a roll and the formula it throws. */
export interface RollPiece {
  readonly text: string;
  readonly formula: string | null;
}

/**
 * Atlas's dice, as far as the reader calls them (API 0.3, newer Atlases only): the rolls written in a text, by the rule
 * Atlas's statblocks read, and rolling a formula with its card. Read by shape; `null` from an Atlas without both.
 */
export interface AtlasDice {
  readonly roll: (formula: string, options?: DiceRollOptions) => boolean;
  readonly rolls: (text: string) => readonly RollPiece[];
}

function isPiece(value: unknown): value is RollPiece {
  return isRecord(value) && typeof value.text === 'string' && (value.formula === null || typeof value.formula === 'string');
}

/** Atlas's dice; `null` where Atlas has none. */
export function diceOf(api: unknown): AtlasDice | null {
  if (!isRecord(api)) return null;
  const roll = callOf(api.dice, 'roll');
  const rolls = callOf(api.dice, 'rolls');
  if (!roll || !rolls) return null;
  return {
    roll: (formula, options) => (options !== undefined ? roll(formula, options) : roll(formula)) === true,
    rolls: (text) => {
      const pieces: unknown = rolls(text);
      return Array.isArray(pieces) && pieces.every(isPiece) ? pieces : [];
    },
  };
}
