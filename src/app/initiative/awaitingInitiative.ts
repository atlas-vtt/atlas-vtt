import type { InitiativeEntry } from '../types/initiativeTypes';

/** Gives `entry` the number `total`, which ends its wait for one; the player whose roll gave it another is named no more. */
export function setInitiative(entry: InitiativeEntry, total: number): void {
  if (entry.initiative !== total || entry.awaitingInitiative) delete entry.rolledBy;
  entry.initiative = total;
  delete entry.awaitingInitiative;
  delete entry.asked;
}

/** Takes the number of `entry` away: it waits for a new one, and nobody was asked for it yet. */
export function clearInitiative(entry: InitiativeEntry): void {
  entry.initiative = 0;
  entry.awaitingInitiative = true;
  delete entry.asked;
  delete entry.rolledBy;
  delete entry.rolledModifier;
  delete entry.tieBreak;
}

/** A roll for initiative: its total, the modifier it added, which only breaks ties, and the player who made it. */
export interface InitiativeRoll {
  total: number;
  modifier: number;
  /** The player's name; unset for the GM's own rolls. */
  by?: string;
}

/** Writes a roll onto its combatant. */
export function applyInitiativeRoll(entry: InitiativeEntry, { total, modifier, by }: InitiativeRoll): void {
  setInitiative(entry, total);
  entry.rolledModifier = modifier;
  delete entry.tieBreak;
  if (by !== undefined) entry.rolledBy = by;
  else delete entry.rolledBy;
}

/** Whether `entry` has a number of its own yet: one rolled or typed, or any an older version wrote. */
export function hasInitiative(entry: Pick<InitiativeEntry, 'initiative' | 'awaitingInitiative'>): boolean {
  return !entry.awaitingInitiative || entry.initiative !== 0;
}
