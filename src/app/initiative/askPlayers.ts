import type { App } from 'obsidian';
import { isPlayersToken } from '../characters/playerTokens';
import { readStatblockRecord } from '../statblocks/resolve/statblockRecord';
import type { ViewAtlasStore } from '../storeFactory';
import type { TokenEntity } from '../types';
import type { InitiativeRules } from '../types/initiativeRulesTypes';
import type { InitiativeEntry } from '../types/initiativeTypes';
import { hasInitiative } from './awaitingInitiative';
import { combatantModifier, ownModifier } from './initiativeModifier';
import { entryToken } from './party';
import { readStatblockModifiers } from './statblockModifiers';

/** The combatants whose players can be asked for initiative: a player's token without a number. */
export function askable(entries: readonly InitiativeEntry[], tokens: Readonly<Record<string, TokenEntity>>): InitiativeEntry[] {
  return entries.filter((entry) => {
    const token = entryToken(tokens, entry);
    return token !== undefined && !hasInitiative(entry) && isPlayersToken(token);
  });
}

/** The roll with its modifier: `1d20+3`, `1d20-1`, the bare dice for none. */
const withModifier = (roll: string, modifier: number): string => (modifier === 0 ? roll : `${roll}${modifier > 0 ? '+' : ''}${modifier}`);

/**
 * Asks the players of the combatants without a number to roll their initiative (`askForInitiative`): each
 * the map's initiative dice with their own modifier, as the GM's own roll for them would be made.
 * Nobody is asked where the scene changed while their statblocks were read.
 */
export async function askPlayersForInitiative(app: App, store: Pick<ViewAtlasStore, 'getState'>, rules: InitiativeRules): Promise<void> {
  const before = store.getState();
  const entries = askable(before.initiative.entries, before.objects.tokens);
  const { modifiers } = await readStatblockModifiers(entries, before.objects.tokens, rules, async (path) => {
    const read = await readStatblockRecord(app, path);
    return read && { fields: read.record, meanings: read.meanings, labels: read.labels, fantasy: read.fantasy };
  });
  const now = store.getState();
  if (now.isMapLoading || now.mapPath !== before.mapPath) return;
  now.askForInitiative(new Map(entries.map((entry) => [entry.id, withModifier(rules.roll, combatantModifier(ownModifier(entry), modifiers.get(entry.id)))])));
}
