// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService } from '../../src/app/services/AssetService';
import { AssetRegistrationUncertainError } from '../../src/app/services/assetRegistrationRecovery';
import { saveTokenPreviews } from '../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import type { TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';
import { prebuildMosaicCanvasAt } from '../../src/app/pixi/mosaicCanvas/prebuildMosaicCanvas';
import { createInMemoryApp, interceptWrites } from '../mocks/inMemoryVault';
import { recordFilePath } from '../../src/app/services/library/libraryPaths';
import { tokenVideoWebm } from '../fixtures/tokenVideoFixture';
import { videoMapWebm } from '../fixtures/videoMapFixture';

/** The start of an MP4: its `ftyp` box, brand `isom`. */
const MP4 = new Uint8Array([0, 0, 0, 24, ...[...'ftypisom'].map((c) => c.charCodeAt(0)), 0, 0, 2, 0, ...[...'isommp41'].map((c) => c.charCodeAt(0))]);

vi.mock('../../src/app/pixi/mosaicCanvas/prebuildMosaicCanvas', () => ({ prebuildMosaicCanvasAt: vi.fn() }));
/** Where set, the next vault check waits inside its reading of the vault for it. */
const vaultReading = vi.hoisted((): { hold: (() => Promise<void>) | null } => ({ hold: null }));
vi.mock('../../src/app/services/vault-sync/vaultListing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/app/services/vault-sync/vaultListing')>();
  return { ...actual, readVault: async (...args: Parameters<typeof actual.readVault>) => { await vaultReading.hold?.(); return actual.readVault(...args); } };
});

const note = 'Bestiary/Goblin.md';
const image = 'Artwork/goblin.webp';
const converted = { image: { arrayBuffer: async () => new Uint8Array([1, 2]).buffer } as Blob, thumbnail: null, preview: null, sourcePreview: null };
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  vi.mocked(prebuildMosaicCanvasAt).mockClear();
});
afterEach(() => Reflect.deleteProperty(window, 'FantasyStatblocks'));
function setup() {
  const { app, files } = createInMemoryApp({ files: { [note]: 'original note', [image]: 'original art' } });
  app.workspace = { ...app.workspace, trigger: vi.fn() };
  app.vault.cachedRead = app.vault.read;
  app.vault.createBinary = vi.fn(async (path: string) => { files.set(path, 'token copy'); return new TFile(path); });
  app.metadataCache.getFileCache = () => ({ frontmatter: { statblock: true, name: 'Goblin', image } });
  app.metadataCache.getFirstLinkpathDest = (path: string) => files.has(path) ? new TFile(path) : null;
  Object.assign(window, { FantasyStatblocks: { isResolved: () => true, getBestiaryCreatures: () => [] } });
  const assetService = AssetService.getInstance(app);
  const preview: TokenPreview = { id: 'goblin', name: 'Custom Goblin', statblockPath: note, key: 'books|goblin', tags: ['Enemy'], showRing: false, size: 2, file: new File(['art'], 'goblin.webp'), previewUrl: 'blob:art', imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: false, isOptimizing: false };
  const options = { app, assetService, mode: 'token' as const, previews: [preview], collection: 'Default', tags: [], waitForOptimized: async () => converted, onSaved: vi.fn() };
  return { app, files, assetService, preview, options };
}

it('saves queued statblock identity, subset tags and ring choice with an owned image', async () => {
  const { files, assetService, options } = setup();
  expect(await saveTokenPreviews(options)).toBe(1);
  const [token] = await assetService.getTokenAssets();
  expect(token).toMatchObject({ name: 'Custom Goblin', statblockPath: note, key: 'books|goblin', tags: ['Enemy'], showRing: false, size: 2 });
  expect(token!.imagePath).not.toBe(image);
  expect(files.get(image)).toBe('original art');
  expect(files.get(note)).toBe('original note');
  expect(options.onSaved).toHaveBeenCalledWith(['goblin']);
  expect(await saveTokenPreviews(options)).toBe(0);
  expect(await assetService.getTokenAssets()).toHaveLength(1);
});

it('retains failed previews for retry and removes only successfully saved previews', async () => {
  const { app, assetService, options, preview } = setup();
  options.previews.push({ ...preview, id: 'wolf', statblockPath: undefined, name: 'Wolf', tags: [] });
  const write = app.vault.createBinary.getMockImplementation()!;
  app.vault.createBinary.mockImplementation(async (path: string) => {
    if (path.includes('Custom_Goblin')) throw new Error('Disk full');
    return write(path);
  });
  expect(await saveTokenPreviews(options)).toBe(1);
  expect(options.onSaved.mock.calls).toEqual([[['wolf']]]);
  expect((await assetService.getTokenAssets()).map(t => t.name)).toEqual(['Wolf']);
});

it('builds the tesserae of a saved map ahead, and of no token', async () => {
  const { app, assetService, options, preview } = setup();
  expect(await saveTokenPreviews(options)).toBe(1);
  expect(prebuildMosaicCanvasAt).not.toHaveBeenCalled();
  const map = { ...preview, id: 'crypt', name: 'Crypt', statblockPath: undefined, tags: [] };
  expect(await saveTokenPreviews({ ...options, mode: 'map', previews: [map] })).toBe(1);
  const [saved] = await assetService.getAssets(undefined, 'map');
  expect(saved!.mapFilePath).toMatch(/^atlas-vtt\/assets\/Crypt_.+\.webp$/);
  expect(prebuildMosaicCanvasAt).toHaveBeenCalledExactlyOnceWith(app, saved!.mapFilePath);
});

it('stores a video map byte for byte under its own extension, in the collection and with the tags chosen', async () => {
  const { app, assetService, options, preview } = setup();
  const file = new File([MP4], 'River.MP4', { type: 'video/mp4' });
  const map = { ...preview, id: 'river', name: 'River', statblockPath: undefined, tags: ['Water'], file };
  const video = { ...converted, image: file };
  expect(await saveTokenPreviews({ ...options, mode: 'map', previews: [map], waitForOptimized: async () => video })).toBe(1);
  const [saved] = await assetService.getAssets(undefined, 'map');
  expect(saved).toMatchObject({ name: 'River', tags: ['Water'], collection: 'Default' });
  expect(saved!.mapFilePath).toMatch(/^atlas-vtt\/assets\/River_.+\.mp4$/);
  expect(new Uint8Array(app.vault.createBinary.mock.calls[0]![1] as ArrayBuffer)).toEqual(MP4);
  expect(prebuildMosaicCanvasAt).toHaveBeenCalledExactlyOnceWith(app, saved!.mapFilePath);
});

it('stores a token\'s video byte for byte under its own extension, framed as the token is', async () => {
  const { app, assetService, options, preview } = setup();
  const bytes = tokenVideoWebm();
  const file = new File([bytes], 'Wisp.webm', { type: 'video/webm' });
  const wisp = { ...preview, id: 'wisp', name: 'Wisp', statblockPath: undefined, showRing: true, file };
  const video = { ...converted, image: file };
  expect(await saveTokenPreviews({ ...options, previews: [wisp], waitForOptimized: async () => video })).toBe(1);
  const [saved] = await assetService.getTokenAssets();
  expect(saved).toMatchObject({ name: 'Wisp', showRing: true });
  expect(saved!.imagePath).toMatch(/^atlas-vtt\/assets\/Wisp_.+\.webm$/);
  expect(new Uint8Array(app.vault.createBinary.mock.calls[0]![1] as ArrayBuffer)).toEqual(new Uint8Array(bytes));
});

it('stores a kept video whose bytes name no format under the extension it came with', async () => {
  const { assetService, options, preview } = setup();
  // An MP4 written the QuickTime way: a `wide` and an `mdat` box first, no `ftyp`.
  const quickTime = new Uint8Array([0, 0, 0, 8, ...[...'wide'].map((c) => c.charCodeAt(0)), 0, 0, 16, 0, ...[...'mdat'].map((c) => c.charCodeAt(0)), 1, 2, 3, 4, 5, 6, 7, 8]);
  const file = new File([quickTime], 'Wisp.mp4', { type: 'video/mp4' });
  const wisp = { ...preview, id: 'wisp', name: 'Wisp', statblockPath: undefined, file };
  expect(await saveTokenPreviews({ ...options, previews: [wisp], waitForOptimized: async () => ({ ...converted, image: file }) })).toBe(1);
  const [saved] = await assetService.getTokenAssets();
  expect(saved!.imagePath).toMatch(/^atlas-vtt\/assets\/Wisp_.+\.mp4$/);
});

it('leaves no video behind when its map cannot be recorded', async () => {
  const { app, assetService, options, preview, files } = setup();
  const file = new File([videoMapWebm()], 'River.webm', { type: 'video/webm' });
  const map = { ...preview, id: 'river', name: 'River', statblockPath: undefined, tags: [], file };
  app.fileManager.trashFile = vi.fn(async (trashed: TFile) => { files.delete(trashed.path); });
  vi.spyOn(assetService, 'addAssets').mockRejectedValue(new Error('index locked'));
  expect(await saveTokenPreviews({ ...options, mode: 'map', previews: [map], waitForOptimized: async () => ({ ...converted, image: file }) })).toBe(0);
  expect(app.vault.createBinary.mock.calls.map(([path]: [string]) => path)).toEqual([expect.stringMatching(/\.webm$/)]);
  expect([...files.keys()].filter((path) => path.endsWith('.webm'))).toEqual([]);
});

describe('a save of the asset index that fails', () => {
  const withThumbnail = async () => ({ ...converted, thumbnail: { arrayBuffer: async () => new Uint8Array([3]).buffer } as Blob });
  const wolf = (preview: TokenPreview, id = 'wolf'): TokenPreview => ({ ...preview, id, name: `Wolf ${id}`, statblockPath: undefined, tags: [] });
  const stored = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/')).sort();

  /** The index cannot be written; where `readable` is false it cannot be read back either, so the save cannot be checked. */
  function refuseIndex(app: ReturnType<typeof setup>['app'], readable: boolean): void {
    const { write, read } = app.vault.adapter;
    let refused = false;
    app.vault.adapter.write = vi.fn(async (path: string, data: string) => {
      if (!path.includes('assets-metadata.json')) return write(path, data);
      refused = true;
      throw new Error('Disk full');
    });
    app.vault.adapter.read = vi.fn(async (path: string) => {
      if (refused && !readable) throw new Error('Storage unavailable');
      return read(path);
    });
  }

  it('takes back a token\'s art and thumbnail when the save fails for certain', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.initialize();
    app.fileManager.trashFile = vi.fn(async (trashed: TFile) => { files.delete(trashed.path); });
    refuseIndex(app, true);
    expect(await saveTokenPreviews({ ...options, previews: [wolf(preview)], waitForOptimized: withThumbnail })).toBe(0);
    expect(app.vault.createBinary).toHaveBeenCalledTimes(2);
    expect(stored(files)).toEqual([]);
    expect(await assetService.getTokenAssets()).toEqual([]);
    expect(options.onSaved).not.toHaveBeenCalled();
  });

  it('takes back a still map\'s art and thumbnail and keeps no record of it when the save fails for certain', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.initialize();
    app.fileManager.trashFile = vi.fn(async (trashed: TFile) => { files.delete(trashed.path); });
    refuseIndex(app, true);
    expect(await saveTokenPreviews({ ...options, mode: 'map', previews: [wolf(preview)], waitForOptimized: withThumbnail })).toBe(0);
    expect(app.vault.createBinary).toHaveBeenCalledTimes(2);
    expect(await assetService.getAssets(undefined, 'map')).toEqual([]);
    expect([...files.keys()].filter((path) => path.includes('/maps/'))).toEqual([]);
    expect(stored(files)).toEqual([]);
    expect(options.onSaved).not.toHaveBeenCalled();
  });

  /** Record files under the folder `kind` cannot be created, from the `from`th on; the index's cache can still be written. */
  function refuseRecords(app: ReturnType<typeof setup>['app'], kind: string, from = 1): void {
    let seen = 0;
    interceptWrites(app.vault, 'create', (path) => {
      if (path.includes(`/${kind}/`) && ++seen >= from) throw new Error('Disk full');
    });
  }
  const cachedIds = (files: Map<string, string>): string[] => Object.keys((JSON.parse(files.get('atlas-vtt/.atlas-data/assets-metadata.json')!) as { assets: object }).assets);

  it('takes back a map, its art and the cache\'s entry when its record file cannot be written', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.initialize();
    refuseRecords(app, 'maps');
    expect(await saveTokenPreviews({ ...options, mode: 'map', previews: [wolf(preview)], waitForOptimized: withThumbnail })).toBe(0);
    expect(await assetService.getAssets(undefined, 'map')).toEqual([]);
    expect(cachedIds(files)).toEqual([]);
    expect(stored(files)).toEqual([]);
    expect(options.onSaved).not.toHaveBeenCalled();
  });

  it('takes back a whole batch of tokens when a later token\'s record file cannot be written', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.initialize();
    refuseRecords(app, 'tokens', 2);
    expect(await saveTokenPreviews({ ...options, previews: [wolf(preview, 'a'), wolf(preview, 'b')], waitForOptimized: withThumbnail })).toBe(0);
    expect(await assetService.getTokenAssets()).toEqual([]);
    expect(cachedIds(files)).toEqual([]);
    expect([...files.keys()].filter((path) => path.includes('/tokens/'))).toEqual([]);
    expect(stored(files)).toEqual([]);
    expect(options.onSaved).not.toHaveBeenCalled();
  });

  /** The cache's write throws after it landed: the whole write's last step, which puts the text in the file's place, does so. */
  function landsThenThrows(app: ReturnType<typeof setup>['app']): () => void {
    const { rename } = app.vault.adapter;
    app.vault.adapter.rename = vi.fn(async (from: string, to: string) => {
      await rename(from, to);
      if (to.endsWith('assets-metadata.json')) throw new Error('Disk full');
    });
    return () => { app.vault.adapter.rename = rename; };
  }

  it('counts a token as saved when the cache\'s write threw after it landed, before the library files were read', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.getTokenAssets();
    landsThenThrows(app);
    expect(await saveTokenPreviews({ ...options, previews: [wolf(preview)] })).toBe(1);
    const [token] = await assetService.getTokenAssets();
    expect(cachedIds(files)).toEqual([token!.id]);
    expect(stored(files)).toEqual([token!.imagePath]);
  });

  /** Starts a vault check and returns once it waits inside its reading of the vault, with what resumes it and its end. */
  async function pauseVaultCheck(assetService: AssetService): Promise<{ resume: () => void; checked: Promise<unknown> }> {
    let resume!: () => void;
    const held = new Promise<void>((resolve) => { resume = resolve; });
    const reached = new Promise<void>((resolve) => {
      vaultReading.hold = async () => { vaultReading.hold = null; resolve(); await held; };
    });
    const checked = assetService.reconcileWithVault();
    await reached;
    return { resume, checked };
  }

  it('keeps a token whose save ran during a vault check when the cache\'s write threw after it landed', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.vaultChecked();
    app.fileManager.trashFile = vi.fn(async (trashed: TFile) => { files.delete(trashed.path); });
    const check = await pauseVaultCheck(assetService);
    const restore = landsThenThrows(app);
    expect(await saveTokenPreviews({ ...options, previews: [wolf(preview)], waitForOptimized: withThumbnail })).toBe(1);
    restore();
    check.resume();
    await check.checked;
    const [token] = await assetService.getTokenAssets();
    expect(token!.name).toBe('Wolf wolf');
    expect(stored(files)).toEqual([token!.imagePath, token!.thumbnailPath].sort());
    expect(cachedIds(files)).toEqual([token!.id]);
    expect(files.has(recordFilePath(token!))).toBe(true);
    expect(options.onSaved).toHaveBeenCalledWith(['wolf']);
  });

  it('keeps a token\'s art and stops when its save ran during a vault check and cannot be checked', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.vaultChecked();
    const check = await pauseVaultCheck(assetService);
    refuseIndex(app, false);
    await expect(saveTokenPreviews({ ...options, previews: [wolf(preview)], waitForOptimized: withThumbnail })).rejects.toBeInstanceOf(AssetRegistrationUncertainError);
    expect(stored(files)).toHaveLength(2);
    expect(app.fileManager.trashFile).not.toHaveBeenCalled();
    expect(options.onSaved).not.toHaveBeenCalled();
    check.resume();
    await check.checked.catch(() => undefined);
  });

  it('goes on with the next hundred after a batch fails, and takes back only that batch\'s files', async () => {
    const { app, files, assetService, options, preview } = setup();
    app.fileManager.trashFile = vi.fn(async (trashed: TFile) => { files.delete(trashed.path); });
    vi.spyOn(assetService, 'addAssets').mockRejectedValueOnce(new Error('index locked'));
    const previews = Array.from({ length: 101 }, (_, index) => wolf(preview, `wolf-${index}`));
    expect(await saveTokenPreviews({ ...options, previews })).toBe(1);
    expect(options.onSaved.mock.calls).toEqual([[['wolf-100']]]);
    const [token] = await assetService.getTokenAssets();
    expect(token!.name).toBe('Wolf wolf-100');
    expect(stored(files)).toEqual([token!.imagePath]);
  });

  it('keeps the art and thumbnail and stops when the save cannot be checked', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.initialize();
    refuseIndex(app, false);
    await expect(saveTokenPreviews({ ...options, previews: [wolf(preview)], waitForOptimized: withThumbnail })).rejects.toBeInstanceOf(AssetRegistrationUncertainError);
    expect(stored(files)).toHaveLength(2);
    expect(app.fileManager.trashFile).not.toHaveBeenCalled();
    expect(options.onSaved).not.toHaveBeenCalled();
  });

  it('keeps a map whole, its art, thumbnail and record, and stops when the save cannot be checked', async () => {
    const { app, files, assetService, options, preview } = setup();
    await assetService.initialize();
    refuseIndex(app, false);
    await expect(saveTokenPreviews({ ...options, mode: 'map', previews: [wolf(preview)], waitForOptimized: withThumbnail })).rejects.toBeInstanceOf(AssetRegistrationUncertainError);
    const [map] = await assetService.getAssets(undefined, 'map');
    expect(stored(files)).toEqual([map!.mapFilePath, map!.thumbnailPath].sort());
    expect(app.fileManager.trashFile).not.toHaveBeenCalled();
  });
});

it('allows saving a statblock token into another collection even when one exists elsewhere', async () => {
  const { assetService, options } = setup();
  await assetService.initialize();
  await assetService.createCollection('Campaign');
  expect(await saveTokenPreviews(options)).toBe(1);
  expect(await saveTokenPreviews({ ...options, collection: 'Campaign' })).toBe(1);
  expect(await saveTokenPreviews({ ...options, collection: 'Campaign' })).toBe(0);
  expect((await assetService.getTokenAssets()).map(t => t.collection)).toEqual(['Default', 'Campaign']);
});

it('makes the cards a plugin marked player characters, and no other', async () => {
  const { assetService, preview, options } = setup();
  const plain = { ...preview, statblockPath: undefined };
  await saveTokenPreviews({ ...options, onCreated: vi.fn(), previews: [{ ...plain, id: 'hero', name: 'Hero', playerCharacter: true as const }, { ...plain, id: 'rat', name: 'Rat' }] as TokenPreview[] });
  expect((await assetService.getTokenAssets()).map((token) => [token.name, token.playerCharacter]).sort()).toEqual([['Hero', true], ['Rat', undefined]]);
});
