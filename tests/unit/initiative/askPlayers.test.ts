import { afterEach, describe, expect, it, vi } from 'vitest';
import { askPlayersForInitiative } from '../../../src/app/initiative/askPlayers';
import { askable } from '../../../src/app/initiative/playersAsks';
import { setPlayerTokenSource } from '../../../src/app/characters/playerTokens';
import { initiativeToFile } from '../../../src/app/initiative/initiativeFile';
import { DND_5E } from '../../../src/app/gameSystems/presets/dnd5e';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { initiativeEntryForToken } from '../../../src/app/stores/initiativeEntries';
import type { TokenEntity } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const RULES = DND_5E.rules.initiative!;
const token = (id: string): TokenEntity => ({ id, kind: 'token', x: 0, y: 0, imagePath: '' });

function fight(): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, 'ask-players');
  const tokens = { hero: token('hero'), bard: token('bard'), ogre: token('ogre') };
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, objects: { ...state.objects, tokens } }));
  for (const each of Object.values(tokens)) store.getState().addToInitiative(initiativeEntryForToken(each));
  return store;
}

const asked = (store: ViewAtlasStore): Record<string, string | undefined> => Object.fromEntries(store.getState().initiative.entries.map((entry) => [entry.tokenId, entry.asked?.formula]));

afterEach(() => setPlayerTokenSource(null));

describe('asking the players for their initiative', () => {
  it('asks each player\'s combatant without a number for the map\'s dice with its own modifier, and nobody else', async () => {
    setPlayerTokenSource({ isPlayers: ({ id }) => id === 'hero' || id === 'bard', subscribe: () => () => undefined });
    const store = fight();
    const [hero, bard] = store.getState().initiative.entries;
    store.getState().updateInitiativeEntry(hero!.id, { initiativeModifier: -1, modifierByHand: true });
    await askPlayersForInitiative(createInMemoryApp().app, store, RULES);
    expect(asked(store)).toEqual({ hero: '1d20-1', bard: '1d20', ogre: undefined });

    // One that has its number is asked no more, now or later
    store.getState().updateInitiativeEntry(bard!.id, { initiative: 11 });
    expect(asked(store)).toEqual({ hero: '1d20-1', bard: undefined, ogre: undefined });
    expect(askable(store.getState(), RULES).map((entry) => entry.tokenId)).toEqual(['hero']);
    // Nor one players do not see in the list
    store.getState().updateInitiativeEntry(hero!.id, { hiddenFromPlayers: true });
    expect(askable(store.getState(), RULES)).toEqual([]);
  });

  it('asks nobody where the GM went to another scene while the statblocks were read', async () => {
    setPlayerTokenSource({ isPlayers: () => true, subscribe: () => () => undefined });
    const store = fight();
    const asking = askPlayersForInitiative(createInMemoryApp().app, store, RULES);
    store.setState({ mapPath: 'elsewhere.atlasmap' });
    const ask = vi.spyOn(store.getState(), 'askForInitiative');
    await asking;
    expect(ask).not.toHaveBeenCalled();
    expect(Object.values(asked(store))).toEqual([undefined, undefined, undefined]);
  });
});

describe('a scene\'s file', () => {
  it('keeps an ask, and nothing of dice in the air', () => {
    const store = fight();
    const [hero, bard] = store.getState().initiative.entries;
    store.getState().askForInitiative(new Map([[hero!.id, '1d20'], [bard!.id, '1d20']]));
    store.getState().throwPlayersInitiative(bard!.id, '1d20');
    const saved = initiativeToFile(store.getState().initiative);
    expect(saved.entries.map((entry) => [entry.tokenId, entry.asked?.formula])).toEqual([['hero', '1d20'], ['bard', undefined], ['ogre', undefined]]);
  });
});
