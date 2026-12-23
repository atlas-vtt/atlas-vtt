import { oneLess, type NumberToken } from './numbers';

/** What one reading of a table cell has: the score, its modifier and the save, each where a number was read. */
export interface AbilityWitness {
  readonly score?: NumberToken;
  readonly mod?: NumberToken;
  readonly save?: NumberToken;
  /** How much the witness counts; 1 when left out. */
  readonly weight?: number;
  /** Set on a witness that was asked only about some of the numbers: one it lacks tells nothing, and costs nothing. */
  readonly partial?: true;
}

export interface SettledAbility {
  readonly score: number;
  readonly save: number;
  /** How badly the readings fit the settled numbers; 0 when all agree. */
  readonly cost: number;
  /**
   * `doubtful`: no numbers fit the readings well, or the score or save is worked out from the others
   * where no witness read its digits. `ambiguous`: other numbers fit them almost as well. Neither
   * where one witness reads all three numbers exactly as settled and none reads a rival score.
   */
  readonly flag: 'doubtful' | 'ambiguous' | null;
  /** Whether one witness reads all three numbers exactly as settled and none reads a rival score. */
  readonly confirmed: boolean;
}

/** The three numbers a cell of the ability table prints, left to right. */
export const SLOTS = ['score', 'mod', 'save'] as const;
export type Slot = (typeof SLOTS)[number];

const PROFICIENCY_BONUSES: readonly number[] = [2, 3, 4, 5, 6, 7, 8, 9];
const MISSING_COST = 0.7;
const DOUBTFUL_FROM = 2.2;
const AMBIGUOUS_WITHIN = 0.3;

/** The modifier a score gives. */
export function modOf(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** How far a reading is from a value: the same, a digit lost or gained ("+" read as 4), one digit mistaken, or unlike. */
function tokenCost(token: NumberToken | undefined, value: number, isSigned: boolean): number {
  if (!token) return MISSING_COST;
  const want = String(Math.abs(value));
  let cost = 3.5;
  if (token.body === want) cost = 0;
  else if (oneLess(token.body, want) || oneLess(want, token.body)) cost = 1;
  else if (token.far.has(Number(want))) cost = 2;
  if (isSigned && value !== 0) {
    if (token.sign === 0) cost += 0.3;
    else if (token.sign !== Math.sign(value)) cost += 1;
  }
  return cost;
}

/**
 * The score and save a cell most likely prints, given what each witness read there: the modifier
 * follows from the score, and a save is the modifier with or without the proficiency bonus (once,
 * or twice for expertise). Every score from 1 to 30 is tried and the cheapest wins.
 */
export function settleAbility(witnesses: readonly AbilityWitness[], proficiency: number | null): SettledAbility {
  let best = { score: 0, save: 0, cost: Infinity };
  let tried = false;
  let second = Infinity;
  const bonuses = proficiency === null ? PROFICIENCY_BONUSES : [proficiency];
  const cost = (slot: Slot, value: number, isSigned: boolean): number =>
    witnesses.reduce((sum, witness) => sum + (witness.partial && !witness[slot] ? 0 : (witness.weight ?? 1) * tokenCost(witness[slot], value, isSigned)), 0);
  for (let score = 1; score <= 30; score++) {
    const mod = modOf(score);
    const base = cost('score', score, false) + cost('mod', mod, true);
    const saves: readonly (readonly [number, number])[] = [[mod, 0], ...bonuses.flatMap((bonus): [number, number][] => [[mod + bonus, 0.1], [mod + 2 * bonus, 0.6]])];
    for (const [save, prior] of saves) {
      const total = base + cost('save', save, true) + prior;
      if (!tried || total < best.cost) {
        second = best.cost;
        best = { score, save, cost: total };
        tried = true;
      } else if (total < second) second = total;
    }
  }
  // one witness that reads score, modifier and save exactly as settled confirms them, unless another reads a different score with the same modifier
  const { score, save } = best;
  const mod = modOf(score);
  const isExact = (witness: AbilityWitness): boolean => witness.score !== undefined && witness.mod !== undefined && witness.save !== undefined
    && tokenCost(witness.score, score, false) === 0 && tokenCost(witness.mod, mod, true) === 0 && tokenCost(witness.save, save, true) === 0;
  const isRival = (witness: AbilityWitness): boolean => witness.score !== undefined && witness.score.n !== score && witness.score.n >= 1 && witness.score.n <= 30 && modOf(witness.score.n) === mod;
  const confirmed = witnesses.some(isExact) && !witnesses.some(isRival);
  // a score or save whose digits no witness read was worked out, not read; a sign the readings lost is the arithmetic's to give
  const isRead = (slot: Slot, value: number): boolean => witnesses.some((witness) => {
    const token = witness[slot];
    return token !== undefined && token.body === String(Math.abs(value)) && (value === 0 || token.sign !== -Math.sign(value));
  });
  const isInferred = !isRead('score', score) || !isRead('save', save);
  let flag: SettledAbility['flag'] = null;
  if (!confirmed && best.cost >= DOUBTFUL_FROM) flag = 'doubtful';
  else if (!confirmed && second - best.cost < AMBIGUOUS_WITHIN) flag = 'ambiguous';
  else if (!confirmed && isInferred) flag = 'doubtful';
  return { ...best, flag, confirmed };
}
