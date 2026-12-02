import type { FogOperation } from '../../../../src/app/types/fogTypes';
import { describe, expect, it } from 'vitest';
import { STRETCHED, type FogLook, type FogPictureFit } from '../../../../src/app/fog/fogLook';
import type { AssetStoring } from '../../../../src/app/online/gm/assets/assetUses.ts';
import { fakeStoring, storedRef } from './fakeStoring.ts';
import { PLAYER_SETTINGS } from './gmLighting.ts';
import { sceneState, sequenced, shareHarness, type ShareHarness } from './shareHarness.ts';

const cover: FogOperation = { id: 'cover', kind: 'fog', timestamp: 1, isErasing: false, type: 'rectangle', x: 0, y: 0, width: 500, height: 500 };

async function fogged(): Promise<ShareHarness> {
  const table = shareHarness(sceneState({ objects: { ...sceneState().objects, fog: { cover } } }), new Map([['maps/cave.webp', new Uint8Array([9, 9, 9])]]));
  table.settings = { ...PLAYER_SETTINGS, fogEdge: { style: 'crackle', width: 40 } };
  table.share.start();
  await table.advance(2_000);
  return table;
}

describe('the fog edge players are sent', () => {
  it('goes with the fog as the GM set it', async () => {
    const table = await fogged();
    const fog = sequenced(table.sent, 'fog');
    expect(fog.at(-1)).toMatchObject({ edge: { style: 'crackle', width: 40 }, fog: [{ type: 'rectangle', erase: false }] });
  });

  it('goes again when the GM changes it, with the same fog, as a change from the last', async () => {
    const table = await fogged();
    const before = sequenced(table.sent, 'fog').at(-1);
    const sent = table.sent.length;
    table.settings = { ...PLAYER_SETTINGS, fogEdge: { style: 'soft', width: 0 } };
    await table.advance(2_000);
    const changes = table.sent.slice(sent).map(({ body }) => body);
    expect(changes).toEqual([expect.objectContaining({ t: 'delta', of: 'fog', set: { edge: { style: 'soft', width: 0 } } })]);
    expect(sequenced(table.sent, 'fog').at(-1)).toEqual({ ...before, seq: (before?.seq ?? 0) + 1, edge: { style: 'soft', width: 0 } });
  });

  it('is left out where Atlas\'s setting cannot be read, so players keep a hard edge', async () => {
    const table = await fogged();
    table.settings = PLAYER_SETTINGS;
    await table.advance(2_000);
    expect(sequenced(table.sent, 'fog').at(-1)).not.toHaveProperty('edge');
  });
});

const MIST = new Uint8Array([1, 2, 3, 4]);
const pictureLook = (fit: FogPictureFit): FogLook => ({ kind: 'picture', path: 'art/mist.png', fit });

async function pictured(fit: FogPictureFit, stored?: AssetStoring): Promise<ShareHarness> {
  const state = sceneState({ objects: { ...sceneState().objects, fog: { cover } }, fogLook: pictureLook(fit) });
  const table = shareHarness(state, new Map([['maps/cave.webp', new Uint8Array([9, 9, 9])]]), undefined, undefined, stored);
  table.fogPictures.set('art/mist.png', { image: { bytes: MIST, mime: 'image/png' }, width: 800, height: 600, file: 'art/mist.png' });
  table.share.start();
  // The scene is shared once its map is read, and the picture is read after the fog first went.
  await table.advance(2_000);
  await table.advance(2_000);
  return table;
}

describe('the fog picture players are sent', () => {
  it('goes with the fog by the id the store keeps it under, stretched over the map', async () => {
    const table = await pictured(STRETCHED);
    expect(sequenced(table.sent, 'fog').at(-1)?.look).toEqual({ picture: await storedRef(MIST, 'image/png') });
  });

  it('is tiled at the world size the GM\'s view lays one tile at: the picture\'s size times the scale', async () => {
    const table = await pictured({ mode: 'tile', scale: 0.5 });
    expect(sequenced(table.sent, 'fog').at(-1)?.look).toEqual({ picture: await storedRef(MIST, 'image/png'), tile: { width: 400, height: 300 } });
  });

  it('is plain fog until the picture has been read, then goes as a change of the look alone', async () => {
    const table = await pictured(STRETCHED);
    const fog = sequenced(table.sent, 'fog');
    expect(fog[0]).not.toHaveProperty('look');
    expect(fog.at(-1)?.fog).toEqual(fog[0]?.fog);
  });

  it('goes again as a change of the tile alone when the GM drags the scale, without the fog', async () => {
    const table = await pictured({ mode: 'tile', scale: 1 });
    const sent = table.sent.length;
    await table.set({ ...table.state(), fogLook: pictureLook({ mode: 'tile', scale: 2 }) });
    await table.advance(2_000);
    const changes = table.sent.slice(sent).map(({ body }) => body);
    expect(changes).toEqual([expect.objectContaining({ t: 'delta', of: 'fog', set: { look: { picture: await storedRef(MIST, 'image/png'), tile: { width: 1600, height: 1200 } } } })]);
  });

  it('is left out for plain fog, a picture that cannot be read and one the store does not keep', async () => {
    const plain = await pictured(STRETCHED);
    await plain.set({ ...plain.state(), fogLook: { kind: 'plain' } });
    await plain.advance(2_000);
    expect(sequenced(plain.sent, 'fog').at(-1)).not.toHaveProperty('look');

    const missing = await pictured(STRETCHED);
    await missing.set({ ...missing.state(), fogLook: { kind: 'picture', path: 'art/gone.png', fit: STRETCHED } });
    await missing.advance(2_000);
    expect(sequenced(missing.sent, 'fog').at(-1)).not.toHaveProperty('look');

    const refused = await pictured(STRETCHED, fakeStoring(() => true));
    expect(sequenced(refused.sent, 'fog').every((fog) => fog.look === undefined)).toBe(true);
  });
});
