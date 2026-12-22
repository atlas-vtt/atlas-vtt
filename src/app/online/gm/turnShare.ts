import { fightForPlayers, runsForPlayers, type FightParts } from '../../initiative/playersFight';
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
 * The GM ids of the tokens players are told hold the turn (the page's turn marker): those of the
 * turn they are shown (`fightForPlayers`), and none while online players are given no initiative list
 * (`initiativeShown`: the player view's switch off, or the GM's tracker closed). By sides a defeated combatant (by the
 * map's resource `definitions`) holds none. Which of them a player is sent at all is the token
 * list's business: only tokens they see.
 */
export function sharedTurnTokens(state: TurnShareState, showInitiative: boolean, definitions: readonly ResourceDefinition[] = []): ReadonlySet<string> {
  if (!initiativeShown(state, { showInitiative, beforeFight: true })) return new Set();
  return new Set(turnHolders(fightForPlayers(state), state.objects.tokens, definitions));
}

/** What decides whether players move only on their turn now. */
export interface TurnMoveRules {
  /** The GM's option: players move a token that fights only on its turn. */
  readonly movesOnTurn: boolean;
  /** The map's resources, by which a combatant is defeated; none without. */
  readonly definitions?: readonly ResourceDefinition[];
}

/** Whether `tokenId` fights in `fight` and does not hold its turn (by sides: its side does not, or it is defeated by the map's resources). */
function waitsForTurn(fight: FightParts | undefined, state: TurnShareState, rules: TurnMoveRules, tokenId: string): boolean {
  return fight?.isActive === true && inFight(fight, tokenId) && !turnHolders(fight, state.objects.tokens, rules.definitions ?? []).includes(tokenId);
}

/**
 * Whether players are told that a token waits for its turn (`held`): the GM chose that players move
 * only on their turn, and in the fight they are shown the turn is another's.
 */
export function heldOutOfTurn(state: TurnShareState, rules: TurnMoveRules, tokenId: string): boolean {
  return rules.movesOnTurn && waitsForTurn(fightForPlayers(state), state, rules, tokenId);
}

/**
 * Whether a player's move of `tokenId` is refused for being out of turn: by the fight itself, also while
 * a hidden combatant acts and players are shown the turn before it as running still (`heldOutOfTurn`
 * says no then). That refusal is any late one's, as of a move made just as the GM passed the turn. A
 * fight that has not begun for them holds nobody back. A token outside the fight moves freely. What
 * players are shown of the fight (the player view's list, the GM's tracker open or closed) changes
 * nothing: closing the tracker never frees every token.
 */
export function movesOutOfTurn(state: TurnShareState, rules: TurnMoveRules, tokenId: string): boolean {
  return rules.movesOnTurn && runsForPlayers(state.initiative) && waitsForTurn(state.initiative, state, rules, tokenId);
}
