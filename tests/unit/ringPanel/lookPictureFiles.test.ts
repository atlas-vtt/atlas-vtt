// JSZip needs Node's ArrayBuffer realm; jsdom's differs and its Blob support is absent.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/app/plugin/atlasLeaves', () => ({ getLoadedAtlasView: () => null }));
// The image workers a test has not: a whole art comes back as two bytes, a picture converted as it came.
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: async () => ({ bytes: new Uint8Array([7, 7]).buffer, width: 200, height: 200 }) }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  optimizeImage: vi.fn(async (source: Blob) => ({ image: source, thumbnail: null, preview: null })),
}));
const converted = vi.hoisted(() => ({ image: new Blob([new Uint8Array([1, 2])]), thumbnail: null, preview: null, sourcePreview: null }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/packages/components/asset-manager/token-creator/tokenImages')>(),
  cropTokenImage: async () => converted,
}));

import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { transferAssets } from '../../../src/app/services/assetTransfer/assetTransfer';
import { exportCollectionBundle, prepareCollectionExport } from '../../../src/app/services/collectionBundle/collectionExport';
import { saveTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import type { EditTokenInput, TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { holdPicture } from '../../../src/app/ringPanel/heldPictures';
import { lookPictures } from '../../../src/app/tokenLooks/lookPictures';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const ASSETS = 'atlas-vtt/assets/';

interface Bench { vault: InMemoryApp; assets: AssetService }

beforeEach(() => { AssetService.resetInstance(); });

async function bench(): Promise<Bench> {
  const vault = createInMemoryApp();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Fen');
  await assets.createCollection('Moor');
  return { vault, assets };
}

const assetFiles = ({ vault }: Bench): string[] => [...vault.files.keys()].filter((path) => path.startsWith(ASSETS)).sort();
const held = (name: string): string => holdPicture(new File([name], `${name}.png`, { type: 'image/png' }));

/** A card as the creator holds it: a new picture from the computer, and what its ring panel set. */
const card = (name: string, look?: TokenLook): TokenPreview => ({
  id: name, name, tags: [], showRing: true, file: new File([name], `${name}.png`, { type: 'image/png' }), previewUrl: `blob:${name}`,
  imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false, ...(look && { look }),
});

/** Saves cards through the creator's own save, as its Create button does; returns the tokens by name. */
async function create(b: Bench, previews: TokenPreview[]): Promise<Record<string, TokenAsset>> {
  await saveTokenPreviews({ app: b.vault.app, assetService: b.assets, mode: 'token', previews, collection: 'Fen', tags: [], waitForOptimized: async () => converted });
  return Object.fromEntries((await b.assets.getTokenAssets()).map((token) => [token.name, token]));
}

/** Edits a library token through the creator's save, as its Edit token does: `changes` are what the GM changed on its card. */
async function edit(b: Bench, token: TokenAsset, changes: Partial<TokenPreview>): Promise<TokenAsset> {
  const editToken: EditTokenInput = { id: token.id, name: token.name, imageUrl: 'app://art', imagePath: token.imagePath, tags: [], showRing: true, look: token.look };
  const preview: TokenPreview = { ...card(token.name), id: token.id, file: null, imageScale: 0.8, look: token.look, storedRing: true, ...changes };
  await saveTokenPreviews({ app: b.vault.app, assetService: b.assets, mode: 'token', previews: [preview], collection: 'Fen', tags: [], editTokens: [editToken], waitForOptimized: async () => converted });
  return (await b.assets.getAssetById(token.id)) as TokenAsset;
}

const background = (token: TokenAsset): string => (token.look?.background as { picture: string }).picture;

describe('a background picture chosen from the computer in the creator', () => {
  it('leaves no file while its cards are not saved, and is stored once for every card that names it', async () => {
    const b = await bench();
    const swamp = held('swamp');
    const cards = [card('Goblin', { background: { picture: swamp } }), card('Kobold', { background: { picture: swamp } })];
    expect(assetFiles(b)).toEqual([]);

    const { Goblin, Kobold } = await create(b, cards);

    expect(background(Goblin!)).toMatch(/^atlas-vtt\/assets\/look-swamp/);
    expect(background(Kobold!)).toBe(background(Goblin!));
    expect(b.vault.files.has(background(Goblin!))).toBe(true);
    // Each token's art and whole art, and the one background
    expect(assetFiles(b)).toHaveLength(5);
  });
});

describe('an edit of a library token', () => {
  it('trashes the background it replaced where nothing else shows it, and keeps it while another token does', async () => {
    const b = await bench();
    const swamp = held('swamp');
    const { Goblin, Kobold } = await create(b, [card('Goblin', { background: { picture: swamp } }), card('Kobold', { background: { picture: swamp } })]);
    const old = background(Goblin!);

    const edited = await edit(b, Goblin!, { look: { ...Goblin!.look, background: { picture: held('cave') } } });
    expect(background(edited)).toMatch(/^atlas-vtt\/assets\/look-cave/);
    expect(b.vault.files.has(background(edited))).toBe(true);
    // The kobold still shows it
    expect(b.vault.files.has(old)).toBe(true);

    await edit(b, Kobold!, { look: { ...Kobold!.look, background: null } });
    expect(b.vault.files.has(old)).toBe(false);
  });

  it('trashes the whole art a new crop drops', async () => {
    const b = await bench();
    const { Goblin } = await create(b, [card('Goblin', { ring: 'atlas:oak' })]);
    const whole = Goblin!.look!.art!.picture;
    expect(b.vault.files.has(whole)).toBe(true);

    const edited = await edit(b, Goblin!, { imageScale: 1.4 });

    expect(edited.look).toEqual({ ring: 'atlas:oak' });
    expect(b.vault.files.has(whole)).toBe(false);
  });

  it('that fails to save takes back the pictures it stored', async () => {
    const b = await bench();
    const { Goblin } = await create(b, [card('Goblin')]);
    const before = assetFiles(b);
    const update = b.assets.updateAsset.bind(b.assets);
    let calls = 0;
    vi.spyOn(b.assets, 'updateAsset').mockImplementation(async (...args) => {
      // The record's name goes through; the look, after the picture was stored, fails.
      if (++calls === 2) throw new Error('The index could not be written');
      return update(...args);
    });

    await expect(edit(b, Goblin!, { look: { ...Goblin!.look, background: { picture: held('cave') } } })).rejects.toThrow('could not be written');

    expect(assetFiles(b)).toEqual(before);
  });
});

describe('a token the creator made', () => {
  it('takes its whole art and background along when deleted', async () => {
    const b = await bench();
    const { Goblin } = await create(b, [card('Goblin', { background: { picture: held('swamp') } })]);
    expect(lookPictures(Goblin!.look)).toHaveLength(2);

    await b.assets.deleteAsset(Goblin!.id);

    expect(assetFiles(b)).toEqual([]);
  });

  it('copied to another collection, names pictures that are there, and they stay while the copy shows them', async () => {
    const b = await bench();
    const { Goblin } = await create(b, [card('Goblin', { background: { picture: held('swamp') } })]);

    const [copy] = (await transferAssets(b.vault.app, b.assets, { assetIds: [Goblin!.id], targetCollectionId: 'Moor', mode: 'copy' })).assets as TokenAsset[];
    await b.assets.deleteAsset(Goblin!.id);

    const pictures = lookPictures(copy!.look);
    expect(pictures).toHaveLength(2);
    for (const path of pictures) expect(b.vault.files.has(path)).toBe(true);
  });

  it('moved to another collection, still finds its pictures', async () => {
    const b = await bench();
    const { Goblin } = await create(b, [card('Goblin', { background: { picture: held('swamp') } })]);

    await transferAssets(b.vault.app, b.assets, { assetIds: [Goblin!.id], targetCollectionId: 'Moor', mode: 'move' });

    const moved = (await b.assets.getAssetById(Goblin!.id)) as TokenAsset;
    expect(moved.collection).toBe('Moor');
    for (const path of lookPictures(moved.look)) expect(b.vault.files.has(path)).toBe(true);
  });

  it('travels in its collection\'s bundle with its pictures', async () => {
    const b = await bench();
    const { Goblin } = await create(b, [card('Goblin', { background: { picture: held('swamp') } })]);

    const preview = await prepareCollectionExport(b.vault.app, b.assets, 'Fen');
    const bundle = await exportCollectionBundle(b.vault.app, b.assets, preview, { kind: 'release', version: 1 });
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await bundle.blob.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string')) as { files: Array<{ vaultPath: string }> };

    const packed = manifest.files.map((file) => file.vaultPath);
    for (const path of lookPictures(Goblin!.look)) expect(packed).toContain(path);
  });
});
