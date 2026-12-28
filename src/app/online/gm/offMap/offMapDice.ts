import { rollDiceFormula } from '../../../tools/DiceTool';
import type { DiceSet } from '../../../types/diceSetTypes';
import type { DiceRolledListener, DiceSource } from '../atlasDice.ts';
import { cryptoRandom } from '../quietRoll.ts';

/** What the dice of a table without a scene are thrown by. */
export interface OffMapDiceInputs {
  rules(): DiceSet;
  /** The dice of a statblock's own template; undefined where it rolls the campaign's. */
  setOf(statblockPath: string | undefined): DiceSet | undefined;
  rollId(): string;
  random?(): number;
}

/** Names no view of Atlas: a roll of these dice belongs to no map. */
export const OFF_MAP_VIEW = 'off-map';

/**
 * Dice for a table that shares no scene: rolled as a map's dice tool rolls them, by the campaign's
 * rules or those of a character's template, and announced to whoever listens, without a map to throw them on.
 */
export function offMapDice(inputs: OffMapDiceInputs): DiceSource {
  const listeners = new Set<DiceRolledListener>();
  return {
    viewId: OFF_MAP_VIEW,
    rules: () => inputs.rules(),
    setFor: (token) => inputs.setOf(token.kind === 'character' ? token.statblockPath : undefined),
    rollDice: (formula, source, origin, options) => {
      const rolled = rollDiceFormula(formula, options?.set ?? inputs.rules(), {
        random: () => inputs.random?.() ?? cryptoRandom(), rollId: () => inputs.rollId(), roller: () => '', onFormulaError: () => undefined,
      }, undefined, options?.advantage, options?.setAppearance);
      if (rolled === null) return null;
      const result = source === undefined ? rolled : { ...rolled, source };
      for (const listener of [...listeners]) listener(result, origin);
      return result;
    },
    on: (_event, listener) => listeners.add(listener),
    off: (_event, listener) => listeners.delete(listener),
  };
}
