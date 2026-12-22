import { defeatedCombatants } from '../../initiative/defeated';
import { playersFight, type FightParts } from '../../initiative/playersFight';
import { inFight, turnHolders } from '../../initiative/turnHolders';
import { initiativeShown } from '../../services/playerInitiativeList';
import type { ResourceDefinition } from '../../resources/resourceTypes';
import type { TokenEntity } from '../../types';

/** What the turn's share reads of a tab's store. */
export interface TurnShareState {
  readonly initiative?: FightParts | undefined;
  readonly initiativeTrackerOpen?: boolean | undefined;
  readonly objects: { readonly tokens: Readonly<Record<string, TokenEntity>> };
}

/**
 * The scene with its fight as players are shown it (`playersFight`): what they are told of the turn is
 * read from it, so a hidden combatant's turn changes nothing they are sent. Itself while they see who acts.
 */
export function toldTurn<S extends TurnShareState>(state: S, definitions: readonly ResourceDefinition[]): S {
  const { initiative } = state;
  if (!initiative?.isActive) return state;
  const { tokens } = state.objects;
  const told = playersFight(initiative, tokens, defeatedCombatants(initiative.entries, tokens, definitions));
  return told === initiative ? state : { ...state, initiative: told };
}

/**
 * The GM ids of the tokens players are told hold the turn (the page's turn marker): those of the
 * running fight's turn (`turnHolders`), and none while online players are given no initiative list
 * (`initiativeShown`: the player view's switch off, or the GM's tracker closed). By sides a defeated combatant (by the
 * map's resource `definitions`) holds none. Which of them a player is sent at all is the token
 * list's business: only tokens they see.
 */
export function sharedTurnTokens(state: TurnShareState, showInitiative: boolean, definitions: readonly ResourceDefinition[] = []): ReadonlySet<string> {
  if (!initiativeShown(state, { showInitiative, beforeFight: true })) return new Set();
  return new Set(turnHolders(state.initiative, state.objects.tokens, definitions));
}

/** What decides whether players move only on their turn now. */
export interface TurnMoveRules {
  /** The GM's option: players move a token that fights only on its turn. */
  readonly movesOnTurn: boolean;
  /** The map's resources, by which a combatant is defeated; none without. */
  readonly definitions?: readonly ResourceDefinition[];
}

/**
 * Whether a player's move of `tokenId` is refused for being out of turn, which the token list tells
 * the page as `held`: the GM chose that players move only on their turn, a fight runs, the token
 * fights in it and does not hold the turn (by sides: its side does not, or it is defeated by the
 * map's resource `definitions`). A token outside the fight moves freely. What players are shown of
 * the fight (the player view's list, the GM's tracker open or closed) changes nothing: the rule
 * holds for the whole fight, so closing the tracker never frees every token.
 */
export function movesOutOfTurn(state: TurnShareState, rules: TurnMoveRules, tokenId: string): boolean {
  if (!rules.movesOnTurn || !state.initiative?.isActive || !inFight(state.initiative, tokenId)) return false;
  return !turnHolders(state.initiative, state.objects.tokens, rules.definitions ?? []).includes(tokenId);
}

/**
 * Why a player's move of `tokenId` is refused by the fight's turn, or null where it is not: `turn`
 * where the page was told that the token waits (`held`), `unsaid` where somebody hidden from players
 * acts while they are shown an earlier turn as running still. That refusal names no reason.
 */
export function turnRefusal(state: TurnShareState, rules: TurnMoveRules, tokenId: string): 'turn' | 'unsaid' | null {
  if (!movesOutOfTurn(state, rules, tokenId)) return null;
  return movesOutOfTurn(toldTurn(state, rules.definitions ?? []), rules, tokenId) ? 'turn' : 'unsaid';
}
