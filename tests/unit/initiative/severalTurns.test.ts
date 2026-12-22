// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { removeCombatant } from '../../../src/app/initiative/offMapCombatants';
import { dealGroupOf } from '../../../src/app/initiative/cardGroups';
import { playerInitiativeList } from '../../../src/app/services/playerInitiativeList';
import { renderPlayerInitiative } from '../../../src/app/services/playerInitiativeView';
import { anotherTurnOf, initiativeEntryForToken } from '../../../src/app/stores/initiativeEntries';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const token = (id: string, extra: Partial<TokenEntity> = {}): TokenEntity => ({ id, kind: 'token', x: 0, y: 0, imagePath: `${id}.png`, ...extra } as TokenEntity);

/** A dragon with two turns a round, at 20 and 10, and a hero at 15; the fight runs. */
function lair(extra: Partial<TokenEntity> = {}): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, 'several-turns');
  const tokens = { dragon: token('dragon', extra), hero: token('hero') };
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, objects: { ...state.objects, tokens } }));
  const { addToInitiative, updateInitiativeEntry } = store.getState();
  const first = addToInitiative(initiativeEntryForToken(tokens.dragon));
  updateInitiativeEntry(first, { initiative: 20, initiativeModifier: 4, modifierByHand: true });
  updateInitiativeEntry(addToInitiative(initiativeEntryForToken(tokens.hero)), { initiative: 15 });
  updateInitiativeEntry(addToInitiative(anotherTurnOf(store.getState().initiative.entries.find(({ id }) => id === first)!)), { initiative: 10 });
  store.getState().startCombat();
  return store;
}

const order = (store: ViewAtlasStore): string[] => store.getState().initiative.entries.map(({ tokenId, initiative }) => `${tokenId} ${initiative}`);

describe('a combatant with several turns a round', () => {
  it('waits for a number of its own for each, and takes the turn at every one', () => {
    const store = lair();
    expect(anotherTurnOf(store.getState().initiative.entries[0]!)).toMatchObject({ tokenId: 'dragon', initiative: 0, awaitingInitiative: true, initiativeModifier: 4, modifierByHand: true });
    expect(order(store)).toEqual(['dragon 20', 'hero 15', 'dragon 10']);
    const turns = [0, 1, 2, 3].map(() => {
      const { round, entries } = store.getState().initiative;
      const holder = entries.find((entry) => entry.isActive);
      store.getState().nextTurn();
      return `${round}: ${holder?.tokenId} ${holder?.initiative}`;
    });
    expect(turns).toEqual(['1: dragon 20', '1: hero 15', '1: dragon 10', '2: dragon 20']);
  });

  it('loses one turn at a time from its card, and its token beside the map only with the last', () => {
    const store = lair({ offMap: true });
    const [first, , last] = store.getState().initiative.entries;
    removeCombatant(store, first!);
    expect(order(store)).toEqual(['hero 15', 'dragon 10']);
    expect(store.getState().objects.tokens.dragon).toBeDefined();
    removeCombatant(store, last!);
    expect(order(store)).toEqual(['hero 15']);
    expect(store.getState().objects.tokens.dragon).toBeUndefined();
  });

  it('leaves the tracker with every turn once its token is deleted', () => {
    const store = lair();
    store.getState().removeObjects(['dragon']);
    expect(order(store)).toEqual(['hero 15']);
  });

  it('has a card for each on the players\' list, told apart, with the turn on the one that has it', () => {
    const store = lair();
    const list = playerInitiativeList(store.getState(), { lookup: null, presets: [] });
    const host = document.createElement('div');
    renderPlayerInitiative(host, list, { showNames: false, showNumbers: true, mapShowsNameplates: false, portraitSrc: () => null });
    const cards = [...host.querySelectorAll('.atlas-initiative-card')];
    expect(cards.map((card) => card.querySelector('.atlas-initiative-card__number')?.textContent)).toEqual(['20', '15', '10']);
    expect(new Set(cards.map((card) => card.getAttribute('data-turn-key'))).size).toBe(3);
    expect(cards.map((card) => card.classList.contains('atlas-initiative-card--active'))).toEqual([true, false, false]);
  });

  it('is dealt a card for each turn where look-alikes share theirs', () => {
    const entries = lair().getState().initiative.entries;
    const groupOf = dealGroupOf({ deck: 10, share: true }, entries, { dragon: token('dragon'), hero: token('hero', { side: 'players' }) });
    expect(new Set(entries.map(groupOf)).size).toBe(3);
  });
});
