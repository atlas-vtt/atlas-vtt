import { describe, expect, it } from 'vitest';
import type { ObservedStore } from '../../../../src/app/online/gm/atlasView.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import { TOKEN_INTERVAL_MS } from '../../../../src/app/online/gm/TokenShare.ts';
import { getHistoryStore, runUntracked } from '../../../../src/app/stores/history';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../../src/app/storeFactory';
import type { SceneLevel } from '../../../../src/app/types/sceneLevelTypes';
import { pngHeader } from '../../../fixtures/uvttFiles';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';
import { shareHarness, token, type ShareHarness } from './shareHarness.ts';

const ANA = 'a'.repeat(20);
const SIDE = 1000;
const LEVELS: SceneLevel[] = [
  { id: 'hall', name: 'Hall', elevation: { bottom: 0, top: 10 }, background: 'maps/hall.png' },
  { id: 'gallery', name: 'Gallery', elevation: { bottom: 10, top: 20 }, background: 'maps/gallery.png' },
];
/** Which pixels of a map hold art, at a tenth of its size: the gallery's right half is transparent. */
const opaque = (path: string | null): Uint8Array => Uint8Array.from({ length: 100 * 100 }, (_, at) => (path === 'maps/gallery.png' && at % 100 >= 50 ? 0 : 1));

interface Gallery extends ShareHarness {
  readonly store: ViewAtlasStore;
  /** Ana puts her hero down at x: which level it stands on then. */
  drop(x: number): Promise<string | undefined>;
}

/** Ana's hero stands on a gallery over a hall, a scene of Atlas's own store; the GM looks at `viewed`. */
async function gallery(viewed: string): Promise<Gallery> {
  const store = createViewAtlasStore(createInMemoryApp().app, `transparent-${viewed}`);
  store.getState().setPersistenceEnabled(false);
  runUntracked(store, () => store.setState((state) => ({
    mapPath: 'Scenes/Gallery.atlasmap', mapLoaded: true, background: 'maps/hall.png', levels: LEVELS, viewedLevel: viewed,
    objects: { ...state.objects, tokens: { hero: token('hero', { x: 105, y: 105, level: 'gallery' }) } },
  })));
  getHistoryStore(store)?.getState().clear();
  const seats: SeatSource = { onlinePlayers: () => [ANA], ownerOf: () => ANA, claimOf: () => 'taken' };
  const maps = new Map(LEVELS.map(({ background }) => [background!, pngHeader(SIDE, SIDE)]));
  const table = shareHarness({} as never, maps, seats, store as unknown as ObservedStore);
  table.belowPictures = {
    levelArt: (path) => Promise.resolve({ width: SIDE, height: SIDE, alpha: { width: 100, height: 100, opaque: opaque(path) } }),
    draw: () => Promise.resolve(null),
  };
  table.pages.join(ANA);
  table.share.start();
  await table.advance(TOKEN_INTERVAL_MS);
  return Object.assign(table, {
    store,
    drop: async (x: number) => {
      await table.advance(1000);
      const list = table.pages.of(ANA).last('tokens');
      table.share.receive(ANA, { t: 'move', scene: list?.scene ?? '', id: list?.tokens[0]?.id ?? '', x, y: 105 });
      await table.settle();
      return store.getState().objects.tokens.hero?.level;
    },
  });
}

describe('a player\'s token put down where the map of its floor is transparent', () => {
  it.each(['gallery', 'hall'])('falls to the floor below, whichever floor the GM looks at (%s), in the move\'s undo step', async (viewed) => {
    const table = await gallery(viewed);
    expect(await table.drop(315)).toBe('gallery');
    expect(await table.drop(735)).toBe('hall');
    const history = getHistoryStore(table.store)!.getState();
    expect(history.pastStates).toHaveLength(2);
    history.undo();
    expect(table.store.getState().objects.tokens.hero).toMatchObject({ x: 315, level: 'gallery' });
  });
});
