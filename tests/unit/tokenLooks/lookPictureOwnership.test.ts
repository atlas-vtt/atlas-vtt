import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/app/plugin/atlasLeaves', () => ({ getLoadedAtlasView: () => null }));

import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { lookPictureName, madeForLook } from '../../../src/app/services/assetImageFiles';
import { RINGS_FOLDER } from '../../../src/app/services/rings/ringFiles';
import { trashReplacedLookPictures } from '../../../src/app/services/tokenLooks/replacedLookPictures';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const A = 'atlas-vtt/assets';
const RING_PICTURE = `${RINGS_FOLDER}/ring_gold-ring.png`;
const MAP = `${A}/Dungeon_1798051913066_k2j4ab.webp`;
const NOTE_PICTURE = 'Art/swamp.png';
const MADE = `${A}/${lookPictureName('Orc', 'webp')}`;
/** A picture an earlier build wrote for a look, named as any stored art is: nothing tells it from the GM's. */
const BEFORE_THE_FIX = `${A}/Orc_1798051913066_x7c2pq.webp`;

interface Bench { vault: InMemoryApp; assets: AssetService }

beforeEach(() => { AssetService.resetInstance(); });

async function bench(): Promise<Bench> {
  const vault = createInMemoryApp({ files: { [RING_PICTURE]: 'RING', [MAP]: 'MAP', [NOTE_PICTURE]: 'SWAMP', [MADE]: 'MADE', [BEFORE_THE_FIX]: 'OLD', [`${A}/orc.webp`]: 'ORC' } });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Fen');
  await assets.addAsset({ type: 'map', name: 'Dungeon', collection: 'Fen', tags: [], mapFilePath: MAP });
  return { vault, assets };
}

const orc = (b: Bench, look: TokenLook): Promise<TokenAsset> =>
  b.assets.addTokenAsset({ name: 'Orc', imagePath: `${A}/orc.webp`, collection: 'Fen', tags: [], look });

/** Every picture a look can name, each picked from the vault: a ring's picture, a map's image, a note's picture, and one an earlier build wrote. */
const picked: TokenLook = {
  background: { picture: RING_PICTURE },
  over: { mask: MAP },
  effects: [{ picture: NOTE_PICTURE, span: 1, at: 'behind' }, { picture: BEFORE_THE_FIX, span: 1, at: 'front' }],
};
const pickedPaths = [RING_PICTURE, MAP, NOTE_PICTURE, BEFORE_THE_FIX];

describe('a picture the GM or a plugin picked from the vault for a look', () => {
  it('stays when the look lets it go, wherever it lies', async () => {
    const b = await bench();
    const token = await orc(b, picked);
    await b.assets.updateAsset(token.id, { look: undefined });

    await trashReplacedLookPictures(b.vault.app, b.assets, token, undefined);

    for (const path of pickedPaths) expect(b.vault.files.has(path)).toBe(true);
  });

  it('stays when the token that wore it is deleted', async () => {
    const b = await bench();
    const token = await orc(b, picked);

    await b.assets.deleteAsset(token.id);

    for (const path of pickedPaths) expect(b.vault.files.has(path)).toBe(true);
    expect(b.vault.files.has(`${A}/orc.webp`)).toBe(false);
  });
});

describe('a picture Atlas wrote for a look', () => {
  it('goes when the look lets it go and nothing else shows it', async () => {
    const b = await bench();
    const token = await orc(b, { background: { picture: MADE } });
    await b.assets.updateAsset(token.id, { look: undefined });

    await trashReplacedLookPictures(b.vault.app, b.assets, token, undefined);

    expect(b.vault.files.has(MADE)).toBe(false);
  });

  it('goes with the token that wore it', async () => {
    const b = await bench();
    const token = await orc(b, { background: { picture: MADE } });

    await b.assets.deleteAsset(token.id);

    expect(b.vault.files.has(MADE)).toBe(false);
  });
});

describe('madeForLook', () => {
  it('knows the name Atlas gives a look\'s picture, also in a collection\'s folder and under the free name a copy or an import gives it', () => {
    const name = lookPictureName('Orc chief', 'png');
    expect(madeForLook(`${A}/${name}`)).toBe(true);
    expect(madeForLook(`atlas-vtt/collections/fen/files/${name}`)).toBe(true);
    expect(madeForLook(`${A}/${name.replace('.png', '-2.png')}`)).toBe(true);
  });

  it('takes nothing else for one: stored art and maps, ring pictures, a renamed copy, or one outside Atlas\'s folder', () => {
    const name = lookPictureName('Orc', 'webp');
    for (const path of [MAP, BEFORE_THE_FIX, RING_PICTURE, `${A}/look_Orc_1798051913066_k2j4ab.webp`, `${A}/look-around.png`, `${A}/my ${name}`, `Art/${name}`]) {
      expect(madeForLook(path), path).toBe(false);
    }
  });
});

describe('a ring that lets its picture go', () => {
  it('leaves it where a token\'s look shows it, picked from the vault', async () => {
    const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');
    const { picturesLooksShow } = await import('../../../src/app/services/tokenLooks/picturesLooksShow');
    const b = await bench();
    const rings = RingLibrary.forApp(b.vault.app);
    rings.keepWhatLooksShow((paths) => picturesLooksShow(b.vault.app, b.assets, paths));
    const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer;
    const ring = { name: 'Gold', picture: 'ring.png', background: 'back.png', opening: { x: 0, y: 0, radius: 0.7 }, span: 1, colouring: 'recolour' as const };
    const gold = (await rings.add(ring, { 'ring.png': bytes('ring'), 'back.png': bytes('back') })).ring;
    const back = `${RINGS_FOLDER}/${gold.background!}`;
    await orc(b, { background: { picture: back } });

    await rings.replace(gold.id, {}, { background: null });
    expect(b.vault.files.has(back)).toBe(true);

    await rings.remove(gold.id);
    expect(b.vault.files.has(back)).toBe(true);
    expect(b.vault.files.has(`${RINGS_FOLDER}/${gold.picture}`)).toBe(false);
    rings.destroy();
  });
});
