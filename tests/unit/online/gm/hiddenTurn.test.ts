import type { ViewState } from '../../../../src/app/types/viewState';
import { describe, expect, it } from 'vitest';
import { MAP_LAYER_INTERVAL_MS } from '../../../../src/app/online/gm/MapLayerShare.ts';
import type { ObservedStore, SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import { TOKEN_INTERVAL_MS } from '../../../../src/app/online/gm/TokenShare.ts';
import { createViewAtlasStore } from '../../../../src/app/storeFactory';
import type { TokenEntity } from '../../../../src/app/types';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';
import { boundOwnership } from './fakeSeats.ts';
import { fakeLayers } from './fakeAtlasTab.ts';
import { GENERIC_SOURCE } from './gmLighting.ts';
import { sceneState, shareHarness, token, tokenLists } from './shareHarness.ts';

const ANA = 'a'.repeat(20);
/** A PNG's signature and header for a 1000 × 800 image: all `imageDimensions` reads. */
const PNG_1000x800 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x03, 0xe8, 0, 0, 0x03, 0x20, 8, 6]);

/** A table on Atlas's own store: Ana's hero, a goblin and an assassin nobody sees fight in turn order, and players move on their turn only. */
async function table() {
  const store = createViewAtlasStore(createInMemoryApp().app, 'hidden-turn');
  store.getState().setPersistenceEnabled(false);
  const tokens: Record<string, TokenEntity> = { hero: token('hero', { x: 105 }), goblin: token('goblin', { x: 315 }), assassin: token('assassin', { x: 525, isHidden: true }) };
  store.setState((state) => ({ ...sceneState({ background: 'maps/cave.png' }), objects: { ...state.objects, tokens }, initiativeTrackerOpen: true }) as Partial<ViewState>);
  for (const id of ['hero', 'assassin', 'goblin']) store.getState().addToInitiative({ tokenId: id, name: id, initiative: 0, initiativeModifier: 0, imagePath: '', isNPC: true });
  store.getState().startCombat();
  const owners = boundOwnership([{ id: ANA, name: 'Ana' }]);
  owners.welcome([{ id: ANA, name: 'Ana' }]);
  owners.give(['hero'], {}, ANA);
  const real = store as unknown as ObservedStore;
  const share = shareHarness(real.getState() as SceneState, new Map([['maps/cave.png', PNG_1000x800]]), owners, real);
  share.settings = { ...share.settings, movesOnTurn: true };
  share.layers = fakeLayers({ state: () => real.getState() as SceneState, source: GENERIC_SOURCE, bounds: { width: 1000, height: 800 }, grid: () => null, collections: null });
  share.pages.join(ANA);
  share.share.start();
  const pass = async (): Promise<void> => {
    await share.settle();
    await share.advance(TOKEN_INTERVAL_MS);
    await share.advance(MAP_LAYER_INTERVAL_MS);
  };
  await pass();
  await pass();
  return { store, share, pass };
}

describe('a hidden combatant\'s turn at an online table', () => {
  it('sends the players nothing as it begins, and the next turn they see as any other', async () => {
    const { store, share, pass } = await table();
    const before = share.sent.length;
    store.getState().nextTurn();
    await pass();
    expect(store.getState().initiative.entries.find((entry) => entry.isActive)?.name).toBe('assassin');
    expect(share.sent.slice(before).map(({ body }) => body)).toEqual([]);

    store.getState().nextTurn();
    await pass();
    const sent = share.sent.slice(before).map(({ body }) => body);
    expect(sent.map((body) => body.t).sort()).toEqual(['initiative', 'tokens']);
    expect(tokenLists(share.sent).at(-1)?.tokens.filter((shared) => shared.turn).map((shared) => shared.x)).toEqual([315]);
  });

  it('lets the one whose turn still shows move on, so nothing tells that somebody hidden acts, and refuses once the next turn shows', async () => {
    const { store, share, pass } = await table();
    const listed = tokenLists(share.sent).at(-1);
    const hero = listed?.tokens.find((shared) => shared.x === 105);
    expect(hero).toMatchObject({ turn: true });
    expect(hero).not.toHaveProperty('held');
    const refusal = (x: number): unknown => {
      share.share.receive(ANA, { t: 'move', scene: listed?.scene ?? '', id: hero?.id ?? '', x, y: 300 });
      const last = share.sent.at(-1)?.body;
      return last?.t === 'move-refused' ? last.reason ?? 'no reason' : 'taken';
    };
    store.getState().nextTurn();
    await pass();
    expect(store.getState().initiative.entries.find((entry) => entry.isActive)?.name).toBe('assassin');
    expect(refusal(400)).toBe('taken');
    store.getState().nextTurn();
    await pass();
    expect(refusal(300)).toBe('turn');
    store.getState().nextTurn();
    await pass();
    expect(refusal(300)).toBe('taken');
  });
});
