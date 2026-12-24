import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../../../../src/app/online/gm/assetServe.ts';
import type { AssetStoring } from '../../../../src/app/online/gm/assets/assetUses.ts';
import { LONGEST_READ_MS } from '../../../../src/app/online/gm/looks/lastTold.ts';
import { MAP_LAYER_INTERVAL_MS } from '../../../../src/app/online/gm/MapLayerShare.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import type { SharedCombatant, SharedInitiative } from '../../../../src/app/online/protocol/index.ts';
import type { TokenEntity } from '../../../../src/app/types';
import type { InitiativeEntry } from '../../../../src/app/types/initiativeTypes';
import type { ViewState } from '../../../../src/app/types/viewState';
import { fakeLayers } from './fakeAtlasTab.ts';
import { fakeStoring } from './fakeStoring.ts';
import { GENERIC_SOURCE } from './gmLighting.ts';
import { sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';

/** What players are told of a combatant's card while its next art is read: the last, as of its token. */

const IMAGES = new Map(['maps/cave.webp', 'art/a.webp', 'art/next.webp'].map((path, index): [string, Uint8Array<ArrayBuffer>] => [path, new Uint8Array([index, 5, 5])]));
const NEXT = 'art/next.webp';
type State = ReturnType<typeof sceneState> & Partial<Pick<ViewState, 'initiative' | 'initiativeTrackerOpen'>>;

/** A fight of one ogre, or a list without it. */
function fight(ogre: Partial<TokenEntity> | null, open = true): State {
  const tokens = ogre === null ? {} : { a: token('a', { ringColor: '#ff0000', ...ogre }) };
  const entries = Object.values(tokens).map(({ imagePath }): InitiativeEntry => ({ id: 'e-a', tokenId: 'a', name: 'Ogre', initiative: 12, initiativeModifier: 0, imagePath: imagePath ?? '', isActive: true, isNPC: true, order: 0 }));
  return { ...sceneState({ objects: { ...sceneState().objects, tokens } }), initiative: { entries, round: 1, isActive: open, config: { autoSort: true } }, initiativeTrackerOpen: open };
}

interface Fight extends ShareHarness {
  show(state: State): Promise<void>;
  answer(kept: boolean): Promise<void>;
  list(): SharedInitiative | null;
  card(): SharedCombatant | undefined;
}

/** A fight whose next art waits until the test answers for it. */
async function started(seats?: SeatSource): Promise<Fight> {
  let answer: (kept: boolean) => void = () => undefined;
  const read = new Promise<boolean>((resolve) => { answer = resolve; });
  const store = fakeStoring();
  const stored: AssetStoring = { ...store, refOf: async (bytes, mime, use, path) => (path !== NEXT || await read ? store.refOf(bytes, mime, use, path) : null) };
  const table = shareHarness(fight({}), IMAGES, seats, undefined, stored);
  table.layers = fakeLayers({ state: () => table.state(), source: GENERIC_SOURCE, bounds: { width: 2000, height: 2000 }, grid: () => null, collections: null });
  table.share.start();
  const later = async (): Promise<void> => { for (let i = 0; i < 3; i++) await table.advance(MAP_LAYER_INTERVAL_MS); };
  await table.set(fight({}));
  await later();
  const list = (): SharedInitiative | null => table.sent.flatMap(({ body }) => (body.t === 'initiative' ? [body.list] : [])).at(-1) ?? null;
  return Object.assign(table, {
    show: async (state: State) => { await table.set(state); await later(); },
    answer: async (kept: boolean) => { answer(kept); await later(); },
    list, card: () => list()?.combatants[0],
  });
}
const hashOf = (path: string): Promise<string> => sha256Hex(IMAGES.get(path)!);

describe('a combatant\'s card whose next art is being read', () => {
  it('is told in its last art and ring until the next is read, its hit points and turn as they are', async () => {
    const table = await started();
    const before = table.card()!;
    expect(before.art?.hash).toBe(await hashOf('art/a.webp'));
    await table.show(fight({ imagePath: NEXT, ringColor: '#00ff00', name: 'Ogre king' } as Partial<TokenEntity>));
    expect(table.card()).toMatchObject({ art: before.art, ring: before.ring });
    await table.answer(true);
    expect(table.card()?.art?.hash).toBe(await hashOf(NEXT));
    expect(table.card()?.ring).toEqual({ colour: '#00ff00' });
  });

  it('is told without art at once where it has none now, by a list that says so', async () => {
    const table = await started();
    await table.show(fight({ imagePath: '' }));
    expect(table.card()?.art).toBeNull();
    expect(table.list()?.keeps).toBe(true);
  });

  it('is told without it where the next cannot be read, or its read never ends', async () => {
    const refused = await started();
    await refused.show(fight({ imagePath: NEXT }));
    expect(refused.card()?.art).not.toBeNull();
    await refused.answer(false);
    expect(refused.card()?.art).toBeNull();
    const endless = await started();
    await endless.show(fight({ imagePath: NEXT }));
    await endless.advance(LONGEST_READ_MS);
    expect(endless.card()?.art).toBeNull();
  });

  it('is told anew after its token was hidden or deleted, the list closed, or its owner changed', async () => {
    for (const away of [fight({ imagePath: NEXT, isHidden: true }), fight(null), fight({ imagePath: NEXT }, false)]) {
      const table = await started();
      await table.show(fight({ imagePath: NEXT }));
      expect(table.card()?.art).not.toBeNull();
      await table.show(away);
      expect(table.card()).toBeUndefined();
      await table.show(fight({ imagePath: NEXT }));
      expect(table.card()?.art).toBeNull();
    }
    let owner = 'ana';
    const table = await started({ onlinePlayers: () => [], ownerOf: () => owner, claimOf: () => 'taken' });
    await table.show(fight({ imagePath: NEXT }));
    expect(table.card()?.art).not.toBeNull();
    owner = 'ben';
    await table.show(fight({ imagePath: NEXT, x: 200 }));
    table.sightChanged();
    await table.show(fight({ imagePath: NEXT, ringColor: '#0000ff' }));
    expect(table.card()?.art).toBeNull();
  });
});
