import { isPlayersToken } from '../characters/playerTokens';
import type { InitiativeRules } from '../types/initiativeRulesTypes';
import type { InitiativeEntry } from '../types/initiativeTypes';
import type { TokenEntity } from '../types';
import { hasInitiative } from './awaitingInitiative';
import { fightForPlayers, type FightScene } from './playersFight';
import { listedByCards, listedBySides } from './sides';

/** A combatant on a token that waits for its number. */
export type WaitingTurn = InitiativeEntry & { readonly tokenId: string };

/**
 * The turns a player's roll can give a number now: of tokens players see in the list, still without
 * one, while the fight goes by numbers (neither by sides nor by dealt cards).
 */
export function waitingTurns(scene: FightScene, rules: InitiativeRules): WaitingTurn[] {
  const fight = fightForPlayers(scene);
  if (fight === undefined || listedBySides(fight, rules) || listedByCards(fight, rules)) return [];
  return fight.entries.filter((entry): entry is WaitingTurn => entry.tokenId !== undefined && !hasInitiative(entry));
}

/** The turns whose players the GM can ask for initiative: those waiting on a player's token, but one whose dice are in the air. */
export function askable(scene: FightScene & { readonly objects: { readonly tokens: Readonly<Record<string, TokenEntity>> } }, rules: InitiativeRules): WaitingTurn[] {
  return waitingTurns(scene, rules).filter(({ tokenId, asked }) => {
    const token = scene.objects.tokens[tokenId];
    return token !== undefined && isPlayersToken(token) && asked?.thrown !== true;
  });
}
