/** Which combatants a fight by cards deals one card to. */

import type { TokenEntity } from '../types';
import type { CardsFight, InitiativeEntry } from '../types/initiativeTypes';
import { cardsNeeded, type CardGroupOf } from './cardDeal';
import { sideOf } from './sides';
import { entryToken } from './party';

/** Which of its token's turns a round each entry is, from 0, by entry id; those without a token are left out. */
function turnNumbers(entries: readonly InitiativeEntry[]): ReadonlyMap<string, number> {
  const turns = new Map<string, number>();
  return new Map(entries.flatMap(({ id, tokenId }): [string, number][] => {
    if (tokenId === undefined) return [];
    const turn = turns.get(tokenId) ?? 0;
    turns.set(tokenId, turn + 1);
    return [[id, turn]];
  }));
}

/**
 * Every combatant its own card; with `share`, combatants that are not on the players' side and
 * look alike (the same art, as the map numbers look-alikes) one card between them. The second turn
 * a round of one (`turns`) shares with the second turns of the others: no creature acts twice on one card.
 */
export function cardGroupOf(tokens: Readonly<Record<string, TokenEntity>>, share: boolean, turns?: ReadonlyMap<string, number>): CardGroupOf {
  return (entry) => {
    const token = entryToken(tokens, entry);
    if (share && token?.imagePath && sideOf(token) !== 'players') {
      const turn = turns?.get(entry.id) ?? 0;
      return `art:${token.imagePath}${turn > 0 ? `#${turn}` : ''}`;
    }
    return `entry:${entry.id}`;
  };
}

/**
 * The groups a deal of `fight` uses: look-alikes share where the fight says so, and also where the
 * deck holds too few cards for one each, as games dealt from a deck of ten have it.
 */
export function dealGroupOf(fight: Pick<CardsFight, 'deck' | 'share'>, entries: readonly InitiativeEntry[], tokens: Readonly<Record<string, TokenEntity>>): CardGroupOf {
  const alone = cardGroupOf(tokens, false);
  if (!fight.share && cardsNeeded(entries, alone) <= fight.deck) return alone;
  return cardGroupOf(tokens, true, turnNumbers(entries));
}

/** How many combatants or groups would go without a card if `fight` dealt now: none where the deck suffices. */
export function cardsShort(fight: Pick<CardsFight, 'deck' | 'share'>, entries: readonly InitiativeEntry[], tokens: Readonly<Record<string, TokenEntity>>): number {
  return Math.max(0, cardsNeeded(entries, dealGroupOf(fight, entries, tokens)) - fight.deck);
}
