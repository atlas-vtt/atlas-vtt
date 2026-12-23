import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignService } from '../../../src/app/campaigns/CampaignService';
import type { CampaignFiles } from '../../../src/app/campaigns/CampaignFiles';
import { setPlayerTokenSource } from '../../../src/app/characters/playerTokens';
import { DND_5E } from '../../../src/app/gameSystems/presets/dnd5e';
import { endAsksWithoutNumbers } from '../../../src/app/initiative/endedAsks';
import { initiativeToFile } from '../../../src/app/initiative/initiativeFile';
import { askable } from '../../../src/app/initiative/playersAsks';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { initiativeEntryForToken } from '../../../src/app/stores/initiativeEntries';
import type { TokenEntity } from '../../../src/app/types';
import type { InitiativeRules } from '../../../src/app/types/initiativeRulesTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { DUNGEON_MAP, playedCampaignWorld, releasePlayedCampaignWorlds, type PlayedCampaignWorld } from '../../mocks/playedCampaignWorld';

const RULES = DND_5E.rules.initiative!;
const BY_SIDES: InitiativeRules = { mode: 'sides', roll: '1d20', firstSide: 'players' };
const token = (id: string): TokenEntity => ({ id, kind: 'token', x: 0, y: 0, imagePath: '' });

function fight(app = createInMemoryApp().app): ViewAtlasStore {
  const store = createViewAtlasStore(app, 'ask-players');
  const tokens = { hero: token('hero'), bard: token('bard'), ogre: token('ogre') };
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, mapPath: DUNGEON_MAP, objects: { ...state.objects, tokens } }));
  for (const each of Object.values(tokens)) store.getState().addToInitiative(initiativeEntryForToken(each));
  return store;
}

const ids = (store: ViewAtlasStore, ...names: string[]): string[] => store.getState().initiative.entries.filter(({ tokenId }) => names.includes(tokenId ?? '')).map(({ id }) => id);
const asked = (store: ViewAtlasStore): (string | undefined)[] => store.getState().initiative.entries.filter((entry) => entry.asked !== undefined).map(({ tokenId }) => tokenId);

afterEach(() => {
  setPlayerTokenSource(null);
  releasePlayedCampaignWorlds();
  vi.restoreAllMocks();
});

describe('asking the players for their initiative', () => {
  it('can be asked of each player\'s combatant without a number that players see, and of nobody else', () => {
    setPlayerTokenSource({ isPlayers: ({ id }) => id === 'hero' || id === 'bard', subscribe: () => () => undefined });
    const store = fight();
    const open = (): (string | undefined)[] => askable(store.getState(), RULES).map(({ tokenId }) => tokenId);
    expect(open()).toEqual(['hero', 'bard']);
    store.getState().askForInitiative(ids(store, 'hero', 'bard'));
    expect(asked(store)).toEqual(['hero', 'bard']);

    // One that has its number is asked no more, now or later
    const [bard] = ids(store, 'bard');
    store.getState().updateInitiativeEntry(bard!, { initiative: 11 });
    store.getState().askForInitiative([bard!]);
    expect(asked(store)).toEqual(['hero']);
    expect(open()).toEqual(['hero']);
    // Nor one players do not see in the list
    store.getState().updateInitiativeEntry(ids(store, 'hero')[0]!, { hiddenFromPlayers: true });
    expect(open()).toEqual([]);
  });
});

describe('the asks of a scene that no longer goes by numbers', () => {
  /** A scene whose collection fights by sides, in the played campaign, whose system is 5e with its turn order. */
  function played(): { world: PlayedCampaignWorld; store: ViewAtlasStore; campaign: CampaignService } {
    const world = playedCampaignWorld({ conditions: [], initiative: BY_SIDES });
    world.play.play('saga');
    const store = fight(world.app);
    endAsksWithoutNumbers(world.app, store);
    store.getState().askForInitiative(ids(store, 'hero', 'bard'));
    return { world, store, campaign: new CampaignService(world.campaigns as unknown as CampaignFiles) };
  }

  it('end as the campaign takes the collection\'s rules, and do not come back with its own', () => {
    const { store, campaign } = played();
    campaign.update('saga', { name: 'The Saga' });
    expect(asked(store)).toEqual(['hero', 'bard']);
    campaign.useCollectionRules('saga', true);
    expect(asked(store)).toEqual([]);
    campaign.useCollectionRules('saga', false);
    expect(asked(store)).toEqual([]);
    store.getState().askForInitiative(ids(store, 'hero'));
    expect(asked(store)).toEqual(['hero']);
  });

  it('stand in a fight that began in turn order, which keeps its numbers whatever the rules say since', () => {
    const { store, campaign } = played();
    store.getState().startCombat(RULES);
    campaign.useCollectionRules('saga', true);
    expect(asked(store)).toEqual(['hero', 'bard']);
  });

  it('end as a fight by sides or cards begins, dice in the air too', () => {
    for (const mode of ['sides', 'cards'] as const) {
      const { store } = played();
      const thrown = store.getState().throwPlayersInitiative(ids(store, 'hero')[0]!);
      store.getState().startCombat({ ...BY_SIDES, mode });
      expect(asked(store), mode).toEqual([]);
      store.getState().landPlayersInitiative(thrown!, { total: 20, modifier: 0 });
      expect(store.getState().initiative.entries.every((entry) => entry.awaitingInitiative), mode).toBe(true);
    }
  });
});

describe('a scene\'s file', () => {
  it('keeps an ask, and nothing of dice in the air', () => {
    const store = fight();
    store.getState().askForInitiative(ids(store, 'hero', 'bard'));
    store.getState().throwPlayersInitiative(ids(store, 'bard')[0]!);
    const saved = initiativeToFile(store.getState().initiative);
    expect(saved.entries.map((entry) => [entry.tokenId, entry.asked !== undefined])).toEqual([['hero', true], ['bard', false], ['ogre', false]]);
  });
});
