// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService } from '../../../src/app/services/AssetService';
import { saveTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import type { EditTokenInput, TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { holdPicture } from '../../../src/app/ringPanel/heldPictures';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// The image workers a test has not: the whole art and a crop come back converted; a background each test decides.
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: async () => ({ bytes: new Uint8Array([7, 7]).buffer, width: 100, height: 100 }) }));
const converted = vi.hoisted(() => ({ image: { arrayBuffer: async () => new Uint8Array([1, 2]).buffer } as Blob, thumbnail: null, preview: null, sourcePreview: null }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/packages/components/asset-manager/token-creator/tokenImages')>(),
  cropTokenImage: async () => converted,
}));
const background = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  optimizeImage: background,
}));
vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn() }));

let addresses = 0;
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  background.mockReset();
  URL.createObjectURL = vi.fn(() => `blob:held-${++addresses}`);
  URL.revokeObjectURL = vi.fn();
});

function vault() {
  const { app, files } = createInMemoryApp({ files: { 'atlas-vtt/assets/orc.webp': 'ORC' } });
  app.workspace.trigger = vi.fn();
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, new Uint8Array(data).join(',')); return new TFile(path); });
  const assetService = AssetService.getInstance(app);
  const assets = (): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/')).sort();
  return { app, files, assetService, assets };
}

/** A card with a new picture and a background picture from the computer, held until the save. */
function card(name: string, changes: Partial<TokenPreview> = {}): TokenPreview {
  const held = holdPicture(new File(['bg'], `${name}-bg.png`, { type: 'image/png' }));
  return {
    id: name, name, tags: [], showRing: true, file: new File(['art'], `${name}.png`, { type: 'image/png' }), previewUrl: 'blob:card',
    imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false, look: { background: { picture: held } }, ...changes,
  };
}

const fails = (): void => { background.mockRejectedValue(new Error('bg optimize failed')); };

describe('a new token whose background picture cannot be stored', () => {
  it('leaves no file behind', async () => {
    const { app, assetService, assets } = vault();
    const before = assets();
    fails();
    expect(await saveTokenPreviews({ app, assetService, mode: 'token', previews: [card('Orc')], collection: 'Default', tags: [], waitForOptimized: async () => converted })).toBe(0);
    expect(assets()).toEqual(before);
    expect(await assetService.getTokenAssets()).toEqual([]);
  });

  it('leaves no file behind while the token saved beside it keeps all of its own', async () => {
    const { app, assetService, assets, files } = vault();
    const before = assets();
    background.mockRejectedValueOnce(new Error('bg optimize failed')).mockResolvedValue({ image: new Blob([new Uint8Array([9])]) });
    const previews = [card('Orc'), card('Imp')];
    expect(await saveTokenPreviews({ app, assetService, mode: 'token', previews, collection: 'Default', tags: [], waitForOptimized: async () => converted })).toBe(1);
    const [imp] = await assetService.getTokenAssets();
    const named = [imp!.imagePath, imp!.look!.art!.picture, (imp!.look!.background as { picture: string }).picture];
    expect(imp!.name).toBe('Imp');
    expect(named.every((path) => files.has(path))).toBe(true);
    expect(assets()).toEqual([...before, ...named].sort());
  });
});

describe('an edited token whose background picture cannot be stored', () => {
  it('stays as it was and leaves no file behind', async () => {
    const { app, assetService, assets } = vault();
    const stored = await assetService.addTokenAsset({ name: 'Orc', imagePath: 'atlas-vtt/assets/orc.webp', tags: [], collection: 'Default' });
    const editToken: EditTokenInput = { id: stored.id, name: 'Orc', imageUrl: 'app://orc', imagePath: stored.imagePath, tags: [], showRing: true };
    const before = assets();
    fails();
    await expect(saveTokenPreviews({ app, assetService, mode: 'token', previews: [card('Renamed Orc', { id: stored.id })], collection: 'Default', tags: [], editTokens: [editToken], waitForOptimized: async () => converted }))
      .rejects.toThrow('bg optimize failed');
    expect(assets()).toEqual(before);
    expect(await assetService.getAssetById(stored.id)).toMatchObject({ name: 'Orc', imagePath: 'atlas-vtt/assets/orc.webp' });
  });
});
