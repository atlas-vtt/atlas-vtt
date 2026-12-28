// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { saveTokenPreviews } from '../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { CreatorSavePreparation } from '../../src/app/packages/components/asset-manager/token-creator/savePreparation';
import type { TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';
import { ringDefaultsOf } from '../../src/app/ringPanel/cardFrame';
import { holdPicture } from '../../src/app/ringPanel/heldPictures';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const mocks = vi.hoisted(() => ({
  whole: vi.fn(),
  crop: vi.fn(),
  vellum: vi.fn(),
  surface: 'see-through' as 'see-through' | 'paper' | 'opaque',
}));

vi.mock('../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: mocks.whole }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/tokenImages', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/app/packages/components/asset-manager/token-creator/tokenImages')>(),
  cropTokenImage: mocks.crop,
}));
vi.mock('../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: mocks.vellum,
  optimizeImage: async (source: Blob) => ({ image: source, thumbnail: null, preview: null, sourcePreview: null }),
  readArtSurface: async () => {
    const mask = { width: 1, height: 1, alpha: new Uint8Array([mocks.surface === 'see-through' ? 0 : 255]) };
    return { surface: mocks.surface, copy: new Blob(), masks: { size: { width: 1, height: 1 }, alpha: mask, cut: mocks.surface === 'paper' ? { ...mask, alpha: new Uint8Array([0]) } : null } };
  },
}));

const makeBlob = (bytes: number[]): Blob => new Blob([new Uint8Array(bytes)]);
const defaultConverted = { image: makeBlob([1, 2, 3, 4]), thumbnail: makeBlob([5, 6, 7, 8]), preview: null, sourcePreview: null };

function card(id: string, overrides: Partial<TokenPreview> = {}): TokenPreview {
  return {
    id,
    name: id,
    tags: ['beasts'],
    showRing: true,
    file: new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], `${id}.png`, { type: 'image/png' }),
    previewUrl: `blob:${id}`,
    imageScale: 1,
    imagePosition: { x: 0, y: 0 },
    isSelected: true,
    isOptimizing: false,
    ...overrides,
  };
}

function setup() {
  const { app, files } = createInMemoryApp();
  app.workspace.trigger = vi.fn();
  const assetService = AssetService.getInstance(app);
  return { app, files, assetService };
}

beforeEach(() => {
  AssetService.resetInstance();
  mocks.surface = 'see-through';
  mocks.whole.mockReset().mockImplementation(async () => ({ bytes: new Uint8Array([7, 7, 7]).buffer, width: 200, height: 200 }));
  mocks.crop.mockReset().mockImplementation(async (_f: File, scale: number) => ({
    image: makeBlob([Math.round(scale * 10), 2]),
    thumbnail: makeBlob([9, 9]),
    preview: null,
    sourcePreview: null,
  }));
  mocks.vellum.mockReset().mockImplementation(async () => ({
    image: makeBlob([4, 4, 4]),
    thumbnail: null,
    preview: null,
    sourcePreview: null,
    clear: 0.4,
  }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('fast Create tokens save', () => {
  it('paints vellums and writes cards side by side within the concurrency cap', async () => {
    let inFlight = 0;
    let peak = 0;
    mocks.vellum.mockImplementation(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 15));
      inFlight--;
      return { image: makeBlob([4, 4]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.4 };
    });

    const { app, assetService } = setup();
    const previews = Array.from({ length: 18 }, (_, i) => card(`Token ${i}`));
    const saved = await saveTokenPreviews({
      app, assetService, mode: 'token', previews, collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted,
    });

    expect(saved).toBe(18);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(6);
  });

  it('bounds background preparation by card count, byte budget and concurrency, and reuses ready work on Create', async () => {
    let inFlight = 0;
    let peak = 0;
    mocks.whole.mockImplementation(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight--;
      return { bytes: new Uint8Array(64).buffer, width: 200, height: 200 };
    });

    const { app, assetService } = setup();
    const defaults = ringDefaultsOf(app);
    const prep = new CreatorSavePreparation(app, async () => defaultConverted, () => 'default-crop', {
      maxCards: 5, maxBytes: 1024 * 1024, concurrency: 2, initialDelayMs: 0, editRestMs: 0,
    });
    const previews = Array.from({ length: 12 }, (_, i) => card(`Card ${i}`, { imageScale: i % 2 === 0 ? 1.4 : 1 }));
    prep.sync(previews, false, defaults);

    await vi.waitFor(() => {
      expect(mocks.whole).toHaveBeenCalledTimes(5);
      expect(mocks.vellum).toHaveBeenCalledTimes(5);
    });
    expect(peak).toBeLessThanOrEqual(2);
    expect(prep.preparedCount).toBe(5);
    expect(prep.totalBytes).toBeGreaterThan(0);

    // Pressing Create for the first 5 prepared cards reuses whole art, edited crops and stored vellums without re-running them.
    const wholeBefore = mocks.whole.mock.calls.length;
    const cropBefore = mocks.crop.mock.calls.length;
    const vellumBefore = mocks.vellum.mock.calls.length;
    const saved = await saveTokenPreviews({
      app, assetService, mode: 'token', previews: previews.slice(0, 5), collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted, preparedSave: prep,
    });
    expect(saved).toBe(5);
    expect(mocks.whole).toHaveBeenCalledTimes(wholeBefore);
    expect(mocks.crop).toHaveBeenCalledTimes(cropBefore);
    expect(mocks.vellum).toHaveBeenCalledTimes(vellumBefore);
    prep.dispose();
    expect(prep.totalBytes).toBe(0);
  });

  it('never reuses stale prepared crop or vellum after an edit and cancels in-flight prep immediately', async () => {
    const { app, assetService } = setup();
    const defaults = ringDefaultsOf(app);
    const prep = new CreatorSavePreparation(app, async () => defaultConverted, () => 'default-crop', {
      initialDelayMs: 0, editRestMs: 500,
    });
    const original = card('Goblin', { imageScale: 1.3 });
    prep.sync([original], false, defaults);
    await vi.waitFor(() => expect(mocks.vellum).toHaveBeenCalledTimes(1));
    expect(mocks.whole).toHaveBeenCalledTimes(1);
    expect(mocks.crop).toHaveBeenCalledTimes(1);

    // Edit zoom and press Create immediately (before editRestMs): crop and vellum must run anew, whole art is still valid.
    const zoomed = { ...original, imageScale: 2.1 };
    prep.sync([zoomed], false, defaults);
    await saveTokenPreviews({
      app, assetService, mode: 'token', previews: [zoomed], collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted, preparedSave: prep,
    });
    expect(mocks.whole).toHaveBeenCalledTimes(1);
    expect(mocks.crop).toHaveBeenCalledTimes(2);
    expect(mocks.crop.mock.calls[1]![1]).toBe(2.1);
    expect(mocks.vellum).toHaveBeenCalledTimes(2);

    // An edit while vellum preparation is in flight aborts the stale job immediately.
    let aborted = false;
    mocks.vellum.mockImplementationOnce((_art: Blob, _layout: unknown, _q: number, opts?: { signal?: AbortSignal }) => new Promise(() => {
      opts?.signal?.addEventListener('abort', () => { aborted = true; });
    }));
    const livePrep = new CreatorSavePreparation(app, async () => defaultConverted, () => 'default-crop', { initialDelayMs: 0, editRestMs: 0 });
    const first = card('Orc');
    livePrep.sync([first], false, defaults);
    await vi.waitFor(() => expect(mocks.vellum).toHaveBeenCalledTimes(3));
    livePrep.sync([{ ...first, name: 'Warlord' }], false, defaults);
    expect(aborted).toBe(true);
    livePrep.dispose();
    prep.dispose();
    expect(livePrep.totalBytes).toBe(0);
    expect(prep.totalBytes).toBe(0);
  });

  it('preserves exact token order and record fields even when later cards finish first', async () => {
    mocks.vellum.mockImplementation(async (_art: Blob, layout: { vellum: { seed: string } }) => {
      const idx = Number(layout.vellum.seed.split(' ')[1]);
      await new Promise((resolve) => setTimeout(resolve, (5 - idx) * 8));
      return { image: makeBlob([idx + 1, 9]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.4 };
    });

    const { app, assetService } = setup();
    const previews = Array.from({ length: 6 }, (_, i) => card(`Unit ${i}`, { tags: [`t${i}`], size: i + 1 }));
    expect(await saveTokenPreviews({
      app, assetService, mode: 'token', previews, collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted,
    })).toBe(6);

    const stored = await assetService.getTokenAssets();
    expect(stored.map((t) => t.name)).toEqual(['Unit 0', 'Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5']);
    expect(stored.map((t) => t.tags)).toEqual([['t0'], ['t1'], ['t2'], ['t3'], ['t4'], ['t5']]);
    expect(stored.map((t) => t.size)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const token of stored) {
      expect(token.look?.art?.picture).toBeTruthy();
      expect((token.look?.background as { picture?: string })?.picture).toBeTruthy();
    }
  });

  it('saves all other cards in order and leaves nothing half-written when one card fails among many', async () => {
    const { app, files, assetService } = setup();
    const origCreateBinary = app.vault.createBinary.bind(app.vault);
    app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => {
      // Fail the wholeArt write for Token_2 AFTER its art/thumbnail may have started writing.
      if (path.includes('look-Token_2_')) throw new Error('Disk full on Token 2');
      return origCreateBinary(path, data);
    });

    const savedIds: string[] = [];
    const previews = Array.from({ length: 6 }, (_, i) => card(`Token ${i}`));
    const count = await saveTokenPreviews({
      app, assetService, mode: 'token', previews, collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted,
      onSaved: (ids) => savedIds.push(...ids),
    });

    expect(count).toBe(5);
    expect(savedIds).toEqual(['Token 0', 'Token 1', 'Token 3', 'Token 4', 'Token 5']);
    expect((await assetService.getTokenAssets()).map((t) => t.name)).toEqual(['Token 0', 'Token 1', 'Token 3', 'Token 4', 'Token 5']);
    // No stray art, thumbnail or vellum file remains for Token 2.
    expect([...files.keys()].filter((p) => p.includes('Token_2'))).toEqual([]);
  });

  it('stops remaining cards and leaves no orphan files when closed mid-save', async () => {
    const { app, files, assetService } = setup();
    const controller = new AbortController();
    let vellumCalls = 0;
    mocks.vellum.mockImplementation(async (_art: Blob, _layout: unknown, _q: number, opts?: { signal?: AbortSignal }) => {
      vellumCalls++;
      if (vellumCalls >= 2) controller.abort();
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return { image: makeBlob([4, 4]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.4 };
    });

    const previews = Array.from({ length: 8 }, (_, i) => card(`Abort ${i}`));
    const saved = await saveTokenPreviews({
      app, assetService, mode: 'token', previews, collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted,
      signal: controller.signal,
    });

    const tokens = await assetService.getTokenAssets();
    expect(tokens).toHaveLength(saved);
    const referenced = new Set<string>();
    for (const token of tokens) {
      referenced.add(token.imagePath);
      if (token.thumbnailPath) referenced.add(token.thumbnailPath);
      if (token.look?.art?.picture) referenced.add(token.look.art.picture);
      if (token.look?.background && 'picture' in token.look.background) referenced.add(token.look.background.picture);
    }
    // Every file written into atlas-vtt/assets/ belongs to a registered token; nothing half-written stays behind.
    const assetFiles = [...files.keys()].filter((p) => p.startsWith('atlas-vtt/assets/'));
    for (const path of assetFiles) expect(referenced.has(path)).toBe(true);
    for (const path of referenced) expect(app.vault.getAbstractFileByPath(path)).toBeInstanceOf(TFile);
  });

  it('stores a background several cards share again for the next card after a write of it failed', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:held-moss');
    const picture = holdPicture(new File([new Uint8Array([1])], 'moss.png', { type: 'image/png' }));
    const { app, assetService } = setup();
    const createBinary = app.vault.createBinary.bind(app.vault);
    let refused = 0;
    app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => {
      if (path.includes('moss') && refused++ === 0) throw new Error('Disk busy');
      return createBinary(path, data);
    });
    const saved = await saveTokenPreviews({
      app, assetService, mode: 'token', previews: Array.from({ length: 6 }, (_, i) => card(`Shared ${i}`, { look: { background: { picture } } })), collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted,
    });
    expect(saved).toBe(5);
    const pictures = new Set((await assetService.getTokenAssets()).map(({ look }) => (look?.background as { picture: string }).picture));
    expect(pictures.size).toBe(1);
    expect(app.vault.getAbstractFileByPath([...pictures][0]!)).toBeInstanceOf(TFile);
  });

  it('reads one large upload at a time', async () => {
    const { app, assetService } = setup();
    let reading = 0;
    let peak = 0;
    const image = { ...makeBlob([1]), arrayBuffer: async () => { peak = Math.max(peak, ++reading); await new Promise((resolve) => setTimeout(resolve, 5)); reading--; return new Uint8Array([1]).buffer; } } as Blob;
    const previews = Array.from({ length: 4 }, (_, i) => {
      const file = new File([new Uint8Array([1])], `River ${i}.webm`, { type: 'video/webm' });
      Object.defineProperty(file, 'size', { value: 200 * 1024 * 1024 });
      return card(`River ${i}`, { file, showRing: false });
    });
    expect(await saveTokenPreviews({ app, assetService, mode: 'map', previews, collection: 'Default', tags: [], waitForOptimized: async () => ({ ...defaultConverted, image }) })).toBe(4);
    expect(peak).toBe(1);
  });

  it('paints chosen vellum behind art that is read as opaque and has a small hole', async () => {
    mocks.surface = 'opaque';
    const { app, assetService } = setup();
    await saveTokenPreviews({
      app, assetService, mode: 'token', previews: [card('Holed', { look: { background: { picture: '', vellum: '#335577' } } as never })], collection: 'Default', tags: [],
      waitForOptimized: async () => defaultConverted,
    });
    expect(mocks.vellum).toHaveBeenCalledTimes(1);
  });

  it('prepares no more cards than its limit when the first ones are still converting, and holds no bytes of art that is kept as it is', async () => {
    const { app } = setup();
    const defaults = ringDefaultsOf(app);
    const prep = new CreatorSavePreparation(app, async () => defaultConverted, () => 'default-crop', { maxCards: 4, initialDelayMs: 0, editRestMs: 0 });
    const cards = Array.from({ length: 10 }, (_, i) => card(`Late ${i}`, { isOptimizing: i < 3 }));
    prep.sync(cards, false, defaults);
    prep.sync(cards.map((each) => ({ ...each, isOptimizing: false })), false, defaults);
    expect(prep.preparedCount).toBe(4);
    prep.dispose();

    const buffered = vi.fn(async () => new ArrayBuffer(8));
    const video = new File([new Uint8Array([1])], 'Wisp.webm', { type: 'video/webm' });
    const kept = new CreatorSavePreparation(app, async () => ({ ...defaultConverted, image: { size: 8 * 1024 * 1024, arrayBuffer: buffered } as unknown as Blob }), () => 'whole', { initialDelayMs: 0, editRestMs: 0 });
    kept.sync([card('Wisp', { file: video, showRing: false })], false, defaults);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(buffered).not.toHaveBeenCalled();
    expect(kept.totalBytes).toBeLessThan(1024 * 1024);
    kept.dispose();
  });

  it('makes every picture once when Create is pressed before the preparation got to it, though the previews change meanwhile', async () => {
    const { app, assetService } = setup();
    const defaults = ringDefaultsOf(app);
    mocks.vellum.mockImplementation(async () => { await new Promise((resolve) => setTimeout(resolve, 8)); return { image: makeBlob([4]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.4 }; });
    const prep = new CreatorSavePreparation(app, async () => defaultConverted, () => 'default-crop', { initialDelayMs: 0, editRestMs: 0, concurrency: 2 });
    const cards = Array.from({ length: 12 }, (_, i) => card(`Early ${i}`));
    prep.sync(cards, false, defaults);
    await new Promise((resolve) => setTimeout(resolve, 5));
    prep.pause();
    const save = saveTokenPreviews({ app, assetService, mode: 'token', previews: cards, collection: 'Default', tags: [], waitForOptimized: async () => defaultConverted, preparedSave: prep });
    // What the creator does whenever it renders again
    const renders = window.setInterval(() => prep.sync([...cards], false, defaults), 3);
    expect(await save).toBe(12);
    window.clearInterval(renders);
    const seeds = mocks.vellum.mock.calls.map(([, layout]) => (layout as { vellum: { seed: string } }).vellum.seed);
    expect(seeds.sort()).toEqual(cards.map(({ name }) => name).sort());
    prep.dispose();
  });

  it('starts no more preparation than its bytes allow, counted by the files before they are converted', async () => {
    const { app } = setup();
    let under = 0;
    let most = 0;
    mocks.whole.mockImplementation(async () => { most = Math.max(most, ++under); await new Promise((resolve) => setTimeout(resolve, 5)); under--; return { bytes: new ArrayBuffer(8 * 1024 * 1024), width: 200, height: 200 }; });
    const prep = new CreatorSavePreparation(app, async () => defaultConverted, () => 'default-crop', { initialDelayMs: 0, editRestMs: 0 });
    const cards = Array.from({ length: 8 }, (_, i) => {
      const file = new File([new Uint8Array([1])], `Deep ${i}.png`, { type: 'image/png' });
      Object.defineProperty(file, 'size', { value: 8 * 1024 * 1024 });
      return card(`Deep ${i}`, { file });
    });
    prep.sync(cards, false, ringDefaultsOf(app));
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(most).toBeLessThanOrEqual(2);
    expect(prep.totalBytes).toBeLessThanOrEqual(32 * 1024 * 1024);
    expect(mocks.whole.mock.calls.length).toBeGreaterThan(1);
    prep.dispose();
    expect(prep.totalBytes).toBe(0);
  });
});
