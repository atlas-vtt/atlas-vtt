// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { saveTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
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
  async function edited(look: TokenAsset['look'], changes: Partial<TokenPreview>): Promise<TokenAsset> {
    const { app, files, assetService, preview } = setup();
    files.set('atlas-vtt/assets/imp.png', 'stored');
    files.set('atlas-vtt/assets/imp-whole.png', 'whole');
    const stored = await assetService.addTokenAsset({ name: 'Imp', imagePath: 'atlas-vtt/assets/imp.png', tags: [], collection: 'Default', showRing: true, ...(look && { look }) });
    const editToken: EditTokenInput = { id: stored.id, name: 'Imp', imageUrl: 'app://imp', imagePath: stored.imagePath, tags: [], showRing: true, look };
    const base: TokenPreview = { ...preview, id: stored.id, file: null, imageScale: 0.8, imagePosition: { x: 0, y: 0 }, look, storedRing: true };
    await saveTokenPreviews({ app, assetService, mode: 'token', previews: [{ ...base, ...changes }], collection: 'Default', tags: [], editToken, waitForOptimized: async () => converted });
    return (await assetService.getAssetById(stored.id)) as TokenAsset;
  }
  const art = { picture: 'atlas-vtt/assets/imp-whole.png', scale: 1.2, x: 0, y: 0.1 };

  it('keeps its whole art where neither picture nor crop changed, with what the panel set', async () => {
    const token = await edited({ ring: 'atlas:iron', art }, { look: { ring: 'atlas:oak', colour: '#086ddd', art } });
    expect(token.look).toEqual({ ring: 'atlas:oak', colour: '#086ddd', art });
  });

  it('drops it where only the stored crop changed: the new crop is what is drawn', async () => {
    const token = await edited({ ring: 'atlas:iron', art }, { imageScale: 1.4 });
    expect(token.look).toEqual({ ring: 'atlas:iron' });
  });

  it('turns the switch older versions read off with "No ring"', async () => {
    const token = await edited(undefined, { look: { ring: null }, showRing: false });
    expect(token).toMatchObject({ look: { ring: null }, showRing: false });
  });
});
