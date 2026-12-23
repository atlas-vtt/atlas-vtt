// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { madeForLook } from '../../../src/app/services/assetImageFiles';
import { saveTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import type { TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { cropReset } from '../../../src/app/packages/components/asset-manager/token-creator/cropMath';
import { vellumToMake } from '../../../src/app/tokenLooks/lookVellum';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// The image workers a test has not: whole art, crops and vellums come back as small pictures, a vellum with the share of
// its opening the art leaves clear that `vellum.clear` says.
const whole = vi.hoisted(() => ({ convert: vi.fn(async () => ({ bytes: new Uint8Array([7, 7]).buffer, width: 200, height: 200 })) }));
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: whole.convert }));
const converted = vi.hoisted(() => ({ image: { arrayBuffer: async () => new Uint8Array([1, 2]).buffer } as Blob, thumbnail: null, preview: null, sourcePreview: null }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/packages/components/asset-manager/token-creator/tokenImages')>(),
  cropTokenImage: async () => converted,
}));
const vellum = vi.hoisted(() => ({ clear: 0.3, render: vi.fn() }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  vellum.clear = 0.3;
  vellum.render.mockReset();
  vellum.render.mockImplementation(async () => ({ image: new Blob([new Uint8Array([9, 9])]), thumbnail: null, preview: null, sourcePreview: null, clear: vellum.clear }));
});

function card(id: string, look?: TokenPreview['look']): TokenPreview {
  return {
    id, name: id, tags: [], showRing: true, file: new File(['art'], `${id}.png`), previewUrl: `blob:${id}`,
    imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false, ...(look && { look }),
  };
}

function setup(previews: TokenPreview[]) {
  const { app, files } = createInMemoryApp();
  app.workspace.trigger = vi.fn();
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, new Uint8Array(data).join(',')); return new TFile(path); });
  const assetService = AssetService.getInstance(app);
  const options = { app, assetService, mode: 'token' as const, previews, collection: 'Default', tags: [], waitForOptimized: async () => converted };
  return { files, assetService, options };
}

const tokens = async (assetService: AssetService): Promise<TokenAsset[]> => assetService.getTokenAssets();

describe('a new card\'s vellum at save', () => {
  it('comes by itself behind see-through art that wears a ring, stored as a picture Atlas made', async () => {
    const { files, assetService, options } = setup([card('Imp')]);
    expect(await saveTokenPreviews(options)).toBe(1);
    const [token] = await tokens(assetService);
    const background = token!.look!.background as { picture: string; vellum: true; auto: true };
    expect(background).toMatchObject({ vellum: true, auto: true });
    expect(madeForLook(background.picture)).toBe(true);
    expect(files.get(background.picture)).toBe('9,9');
    // Made from the whole art as the card lays it out, at the size the token needs and no larger than a token's whole art.
    const [, layout] = vellum.render.mock.calls[0]!;
    expect(layout).toMatchObject({ aspect: 1, maxSize: 1024, vellum: { kind: 'vellum', seed: 'Imp' } });
  });

  it('comes by itself to none whose art covers its opening, nor to a card without a ring', async () => {
    vellum.clear = 0.01;
    const covered = setup([card('Wall')]);
    await saveTokenPreviews(covered.options);
    expect((await tokens(covered.assetService))[0]!.look?.background).toBeUndefined();
    vellum.render.mockClear();
    const bare = setup([card('Bare', { ring: null })]);
    await saveTokenPreviews(bare.options);
    expect(vellum.render).not.toHaveBeenCalled();
    expect((await tokens(bare.assetService))[0]!.look?.background).toBeUndefined();
  });

  it('stays none where None was chosen', async () => {
    const { assetService, options } = setup([card('Ghost', { background: null })]);
    await saveTokenPreviews(options);
    expect(vellum.render).not.toHaveBeenCalled();
    expect((await tokens(assetService))[0]!.look).toEqual({ background: null, art: expect.anything() });
  });

  it('is made in the colour chosen, and stays chosen', async () => {
    const { assetService, options } = setup([card('Wisp', { background: vellumToMake('#9a7896') })]);
    await saveTokenPreviews(options);
    const background = (await tokens(assetService))[0]!.look!.background as { picture: string; vellum: string };
    expect(background.vellum).toBe('#9a7896');
    expect(background).not.toHaveProperty('auto');
    expect(background.picture).not.toBe('atlas:vellum');
    const hue = (vellum.render.mock.calls[0]![1] as { vellum: { hue: number } }).vellum.hue;
    expect(hue).toBeGreaterThan(0.8);
  });

  it('gives forty cards forty vellums, each from its own art', async () => {
    const previews = Array.from({ length: 40 }, (_, index) => card(`Token ${index}`));
    const { assetService, options } = setup(previews);
    expect(await saveTokenPreviews(options)).toBe(40);
    const pictures = (await tokens(assetService)).map((token) => (token.look?.background as { picture: string }).picture);
    expect(new Set(pictures).size).toBe(40);
    expect(new Set(vellum.render.mock.calls.map(([, layout]) => (layout as { vellum: { seed: string } }).vellum.seed)).size).toBe(40);
  });

  it('never stores a vellum still to be made, where it cannot be made', async () => {
    vellum.render.mockRejectedValue(new Error('No workers'));
    const { assetService, options } = setup([card('Imp', { background: vellumToMake(true) })]);
    expect(await saveTokenPreviews(options)).toBe(1);
    expect((await tokens(assetService))[0]!.look?.background).toBeUndefined();
  });
});

describe('an edited token\'s vellum at save', () => {
  const STORED = { picture: 'atlas-vtt/assets/look-Imp_vellum_1798063169469_e0gair.webp', vellum: true as const, auto: true as const };

  async function edited(before: { look?: TokenAsset['look']; showRing?: boolean }, changes: Partial<TokenPreview>): Promise<{ token: TokenAsset; written: string[] }> {
    const { files, assetService, options } = setup([]);
    files.set('atlas-vtt/assets/imp.png', '3');
    const before_ = new Set(files.keys());
    const showRing = before.showRing ?? true;
    const stored = await assetService.addTokenAsset({ name: 'Imp', imagePath: 'atlas-vtt/assets/imp.png', tags: [], collection: 'Default', showRing, ...(before.look && { look: before.look }) });
    const hadRing = showRing && before.look?.ring !== null;
    const preview: TokenPreview = {
      ...card('Imp', before.look), id: stored.id, file: null, previewUrl: 'app://imp', ...cropReset({ file: null, storedRing: showRing }, hadRing), showRing, storedRing: showRing, hadRing, ...changes,
    };
    await saveTokenPreviews({ ...options, previews: [preview], editToken: { id: stored.id, name: 'Imp', imageUrl: 'app://imp', imagePath: stored.imagePath, tags: [], showRing, look: before.look } });
    return { token: (await assetService.getAssetById(stored.id)) as TokenAsset, written: [...files.keys()].filter((path) => !before_.has(path) && path.includes('/assets/')) };
  }

  it('writes nothing for a token only opened and renamed', async () => {
    const plain = await edited({ look: { ring: 'atlas:iron' } }, { name: 'Imp the Second' });
    expect(vellum.render).not.toHaveBeenCalled();
    expect(plain.written).toEqual([]);
    expect(plain.token.look).toEqual({ ring: 'atlas:iron' });
    const withVellum = await edited({ look: { ring: 'atlas:iron', background: STORED } }, { name: 'Imp the Third' });
    expect(vellum.render).not.toHaveBeenCalled();
    expect(withVellum.written).toEqual([]);
    expect(withVellum.token.look).toEqual({ ring: 'atlas:iron', background: STORED });
  });

  it('keeps None after saving, opening again and changing the ring', async () => {
    const { token } = await edited({ look: { ring: 'atlas:iron', background: null } }, { look: { ring: 'atlas:oak', background: null } });
    expect(token.look).toEqual({ ring: 'atlas:oak', background: null });
    const again = await edited({ look: token.look }, { look: { ring: null, background: null } });
    const back = await edited({ look: again.token.look, showRing: false }, { look: { ring: 'atlas:iron', background: null }, showRing: true });
    expect(vellum.render).not.toHaveBeenCalled();
    expect(back.token.look).toEqual({ ring: 'atlas:iron', background: null });
  });

  it('gives a token that had no ring vellum by itself once the edit puts one on', async () => {
    const { token } = await edited({ look: { ring: null }, showRing: false }, { look: { ring: 'atlas:iron' }, showRing: true });
    expect(token.look?.background).toMatchObject({ vellum: true, auto: true });
  });
});

describe('a vellum an edit replaces', () => {
  it('goes to the trash once the token wears a new one and nothing else shows it', async () => {
    const OLD = 'atlas-vtt/assets/look-Imp_vellum_1798063169469_e0gair.webp';
    const { files, assetService, options } = setup([]);
    files.set('atlas-vtt/assets/imp.png', '3');
    files.set(OLD, 'old vellum');
    const look = { ring: 'atlas:iron', background: { picture: OLD, vellum: '#c4a064' } };
    const stored = await assetService.addTokenAsset({ name: 'Imp', imagePath: 'atlas-vtt/assets/imp.png', tags: [], collection: 'Default', showRing: true, look });
    const preview: TokenPreview = { ...card('Imp', look), id: stored.id, file: new File(['new art'], 'imp2.png'), hadRing: true };
    await saveTokenPreviews({ ...options, previews: [preview], editToken: { id: stored.id, name: 'Imp', imageUrl: 'app://imp', imagePath: stored.imagePath, tags: [], showRing: true, look } });
    const background = ((await assetService.getAssetById(stored.id)) as TokenAsset).look!.background as { picture: string; vellum: string };
    expect(background.vellum).toBe('#c4a064');
    expect(background.picture).not.toBe(OLD);
    expect(files.has(OLD)).toBe(false);
  });
});
