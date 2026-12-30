// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { saveTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { onStoredArt } from '../../../src/app/packages/components/asset-manager/token-creator/useStoredArt';
import { cardArt } from '../../../src/app/ringPanel/cardArt';
import { ringDefaultsOf } from '../../../src/app/ringPanel/cardFrame';
import type { EditTokenInput, TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { tokenVideoWebm } from '../../fixtures/tokenVideoFixture';

// The whole art is converted in the image workers, which a test has not: it comes back as a 200 × 100 picture.
const whole = vi.hoisted(() => ({ convert: vi.fn(async () => ({ bytes: new Uint8Array([7, 7]).buffer, width: 200, height: 100 })) }));
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: whole.convert }));
const converted = vi.hoisted(() => ({ image: { arrayBuffer: async () => new Uint8Array([1, 2]).buffer } as Blob, thumbnail: null, preview: null, sourcePreview: null }));
// So is a crop: it comes back as the converted picture.
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/packages/components/asset-manager/token-creator/tokenImages')>(),
  cropTokenImage: async () => converted,
}));

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  whole.convert.mockClear();
});

function setup() {
  const { app, files } = createInMemoryApp();
  app.workspace.trigger = vi.fn();
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, new Uint8Array(data).join(',')); return new TFile(path); });
  const assetService = AssetService.getInstance(app);
  const preview: TokenPreview = {
    id: 'imp', name: 'Imp', tags: [], showRing: true, file: new File(['art'], 'imp.png'), previewUrl: 'blob:art',
    imageScale: 1, imagePosition: { x: 0.088, y: -0.044 }, isSelected: true, isOptimizing: false, look: { ring: 'atlas:oak', over: 'top' },
  };
  const options = { app, assetService, mode: 'token' as const, previews: [preview], collection: 'Default', tags: [], waitForOptimized: async () => converted };
  return { app, files, assetService, preview, options };
}

describe('a new token keeps its whole art', () => {
  it('beside the cropped picture, as its look\'s art with the card\'s zoom and position', async () => {
    const { files, assetService, options } = setup();
    expect(await saveTokenPreviews(options)).toBe(1);
    const [token] = await assetService.getTokenAssets();
    expect(token!.showRing).toBe(true);
    expect(token!.look).toMatchObject({ ring: 'atlas:oak', over: 'top', art: { x: 0.1, y: -0.05 } });
    const art = token!.look!.art!;
    expect(art.picture).not.toBe(token!.imagePath);
    expect(files.get(art.picture)).toBe('7,7');
    // A 2:1 picture at zoom 1 is the well wide: its longer side, by the token's outer edge (88 % of the well)
    expect(art.scale).toBeCloseTo(1 / 0.88, 3);
    expect(files.get(token!.imagePath)).toBe('1,2');
  });

  it('and is saved without it where it cannot be made, as Atlas always drew it', async () => {
    const { assetService, options } = setup();
    whole.convert.mockRejectedValueOnce(new Error('No workers'));
    expect(await saveTokenPreviews(options)).toBe(1);
    const [token] = await assetService.getTokenAssets();
    expect(token!.look).toEqual({ ring: 'atlas:oak', over: 'top' });
  });

  it('but a video is whole already', async () => {
    const { assetService, options, preview } = setup();
    const video = new File([tokenVideoWebm()], 'imp.webm', { type: 'video/webm' });
    expect(await saveTokenPreviews({ ...options, previews: [{ ...preview, file: video, look: undefined }], waitForOptimized: async () => ({ ...converted, image: video }) })).toBe(1);
    const [token] = await assetService.getTokenAssets();
    expect(whole.convert).not.toHaveBeenCalled();
    expect(token!.look).toBeUndefined();
  });
});

describe('an edited token\'s look', () => {
  const base = (look: TokenAsset['look']): TokenPreview => ({ ...setup().preview, file: null, imageScale: 0.8, imagePosition: { x: 0, y: 0 }, look, storedRing: true });
  /** `meanwhile` is the look the library gives the token while its card is open. */
  async function edited(look: TokenAsset['look'], changes: Partial<TokenPreview>, meanwhile?: TokenAsset['look']): Promise<TokenAsset> {
    const { app, files, assetService } = setup();
    files.set('atlas-vtt/assets/imp.png', 'stored');
    files.set('atlas-vtt/assets/imp-whole.png', 'whole');
    const stored = await assetService.addTokenAsset({ name: 'Imp', imagePath: 'atlas-vtt/assets/imp.png', tags: [], collection: 'Default', showRing: true, ...(look && { look }) });
    const editToken: EditTokenInput = { id: stored.id, name: 'Imp', imageUrl: 'app://imp', imagePath: stored.imagePath, tags: [], showRing: true, look };
    if (meanwhile) await assetService.updateAsset(stored.id, { look: meanwhile });
    await saveTokenPreviews({ app, assetService, mode: 'token', previews: [{ ...base(look), ...changes, id: stored.id }], collection: 'Default', tags: [], editTokens: [editToken], waitForOptimized: async () => converted });
    return (await assetService.getAssetById(stored.id)) as TokenAsset;
  }
  const art = { picture: 'atlas-vtt/assets/imp-whole.png', scale: 1.2, x: 0, y: 0.1 };

  it('keeps its whole art where neither picture nor crop changed, with what the panel set', async () => {
    const token = await edited({ ring: 'atlas:iron', art }, { look: { ring: 'atlas:oak', colour: '#086ddd', art } });
    expect(token.look).toEqual({ ring: 'atlas:oak', colour: '#086ddd', art });
  });

  it('moves it where the card did, all of it kept, however often the token is laid out anew', async () => {
    let look: TokenAsset['look'] = { ring: 'atlas:iron', art };
    for (const [x, y, zoom] of [[0.6, 0, 1.1], [-0.4, 0.3, 0.7], [0, 0.1, 1.5]] as const) {
      const opened = { ...base(look), storedArt: { art: look!.art!, url: 'app://whole' } };
      const size = { width: 100, height: 200 };
      const start = { ...opened, ...onStoredArt(opened, size, ringDefaultsOf(null)) };
      // Opened, the card shows the art where the token has it
      expect(cardArt(art.picture, start.imageScale!, start.imagePosition!, size, true)).toEqual(look!.art);
      expect(start.previewUrl).toBe('app://whole');
      const token = await edited(look, { ...start, look, imageScale: zoom, imagePosition: { x, y } });
      expect(token.look).toEqual({ ring: 'atlas:iron', art: cardArt(art.picture, zoom, { x, y }, size, true) });
      look = token.look;
    }
  });

  it('keeps it where a card on the whole art changed nothing of it', async () => {
    const opened = { ...base({ ring: 'atlas:iron', art }), storedArt: { art, url: 'app://whole' } };
    const token = await edited({ ring: 'atlas:iron', art }, { ...onStoredArt(opened, { width: 300, height: 200 }, ringDefaultsOf(null)), look: { ring: 'atlas:oak', art } });
    expect(token.look).toEqual({ ring: 'atlas:oak', art });
  });

  it('drops it where only the stored crop changed and the card had no whole art: the new crop is what is drawn', async () => {
    const token = await edited({ ring: 'atlas:iron', art }, { imageScale: 1.4 });
    expect(token.look).toEqual({ ring: 'atlas:iron' });
  });

  it('drops whole art the library gave while the card was open where the card cropped the picture: the card is the later word', async () => {
    const token = await edited({ ring: 'atlas:iron' }, { imageScale: 1.4 }, { ring: 'atlas:iron', art });
    expect(token.look).toEqual({ ring: 'atlas:iron' });
  });

  it('turns the switch older versions read off with "No ring"', async () => {
    const token = await edited(undefined, { look: { ring: null }, showRing: false });
    expect(token).toMatchObject({ look: { ring: null }, showRing: false });
  });
});
