import { describe, expect, it, vi } from 'vitest';
import { WorldMapForms } from '../../../../src/app/online/gm/book/worldMapForms.ts';
import { WorldMapSigns } from '../../../../src/app/online/gm/book/worldMapSigns.ts';
import { MapImages } from '../../../../src/app/online/gm/book/mapImages.ts';
import { MAX_VIDEO_MAP_BYTES } from '../../../../src/app/pixi/mosaicCanvas/video/videoMapFiles';
import { WORLD_MAP_PROBLEM_TEXT, WorldMaps, type FileStat } from '../../../../src/app/online/gm/book/worldMap.ts';
import type { WorldMapTree } from '../../../../src/app/online/gm/book/worldMapGate.ts';
import type { VaultImage } from '../../../../src/app/online/gm/TokenShare.ts';
import { ASSET_CAPS } from '../../../../src/app/online/protocol/index.ts';
import { fakeStoring } from './fakeStoring.ts';
import { NO_STRETCH } from '../../../../src/app/grid/mapStretch';

const tree = (image: string): WorldMapTree => ({ root: 'world', levels: [{ key: 'world', title: 'World', image, stretch: NO_STRETCH, entrances: [] }] });

/** A PNG's header naming its size, which is all the size is read from. */
function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

/** The world map of `image` read from `files`, once everything is read: what it is, and why it is none. */
async function read(image: string, files: Record<string, { stat: FileStat; image: VaultImage | null }>, stored = fakeStoring()): Promise<{ map: unknown; problem: unknown }> {
  const maps = new WorldMaps({
    stat: (path) => files[path]?.stat ?? null,
    readImage: (path) => Promise.resolve(files[path]?.image ?? null),
    source: () => Promise.resolve(tree(image)),
    read: () => undefined,
    stored,
  });
  // Hashing and storing take more than a few turns on a busy machine: wait up to two seconds.
  const until = Date.now() + 2000;
  while (maps.get() === undefined && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 0));
  return { map: maps.get(), problem: maps.problem() };
}

/**
 * The GM is told why players get no world map: its file is gone, too large, no image players can open
 * or not kept by the asset store. A world map players are sent has no problem.
 */
describe('a world map whose image cannot be sent', () => {
  const stat = (size: number): FileStat => ({ mtime: 1, size });

  it('says why: missing, too large, no image players can open, or not kept by the store', async () => {
    expect(await read('Maps/Gone.png', {})).toEqual({ map: null, problem: 'missing' });
    const huge = png(9000, 9000);
    expect(await read('Maps/Huge.png', { 'Maps/Huge.png': { stat: stat(ASSET_CAPS.image + 1), image: { bytes: huge, mime: 'image/png' } } })).toEqual({ map: null, problem: 'too-large' });
    expect(await read('Maps/World.svg', { 'Maps/World.svg': { stat: stat(10), image: null } })).toEqual({ map: null, problem: 'unreadable' });
    expect(await read('Maps/Broken.png', { 'Maps/Broken.png': { stat: stat(3), image: { bytes: new Uint8Array([1, 2, 3]), mime: 'image/png' } } })).toEqual({ map: null, problem: 'unreadable' });
    const shire = png(800, 600);
    expect(await read('Maps/Shire.png', { 'Maps/Shire.png': { stat: stat(shire.length), image: { bytes: shire, mime: 'image/png' } } }, fakeStoring(() => true))).toEqual({ map: null, problem: 'unstored' });
  });

  it('has none for an image players are sent, wherever in the vault it lies', async () => {
    const shire = png(8504, 6591);
    const { map, problem } = await read('Maps/Shire.png', { 'Maps/Shire.png': { stat: stat(shire.length), image: { bytes: shire, mime: 'image/png' } } });
    expect(map).toMatchObject({ map: { width: 8504, height: 6591 } });
    expect(problem).toBeNull();
  });

  it('takes the still of an animated map once for all pages, one map after the other, while nobody waits for it', async () => {
    const still = png(1920, 1080);
    const taking: { path: string; done: () => void }[] = [];
    let heard = 0;
    const images = new MapImages({
      stat: (path) => stat(path.endsWith('Vast.webm') ? MAX_VIDEO_MAP_BYTES + 1 : ASSET_CAPS.image + 1),
      readImage: (path) => new Promise((done) => void taking.push({ path, done: () => done({ bytes: still, mime: 'image/png' }) })),
      read: () => void (heard += 1),
      stored: fakeStoring(),
    });
    const ask = (): unknown[] => ['Maps/Falls.webm', 'Maps/Sea.webm'].flatMap((path) => [images.get(path, 'tiles'), images.get(path, 'whole')]);
    expect(ask()).toEqual([null, null, null, null]);
    expect(images.problemOf('Maps/Falls.webm')).toBeNull();
    await vi.waitFor(() => expect(taking.map(({ path }) => path)).toEqual(['Maps/Falls.webm']));
    taking[0]!.done();
    await vi.waitFor(() => expect(taking.map(({ path }) => path)).toEqual(['Maps/Falls.webm', 'Maps/Sea.webm']));
    taking[1]!.done();
    await vi.waitFor(() => expect(heard).toBe(2));
    // Measured by the still, not by a video heavier than the store keeps an image
    expect(ask()).toMatchObject(Array.from({ length: 4 }, () => ({ width: 1920, height: 1080 })));
    expect(taking).toHaveLength(2);
    expect(images.get('Maps/Vast.webm')).toBeNull();
    expect(images.problemOf('Maps/Vast.webm')).toBe('too-large');
  });

  /** Map images whose stills the test takes, of files it may change meanwhile. */
  function stills(files: Record<string, FileStat>): { images: MapImages; taking: string[]; take: () => void } {
    const taking: string[] = [];
    const waiting: (() => void)[] = [];
    const images = new MapImages({
      stat: (path) => files[path] ?? null, read: () => undefined, stored: fakeStoring(),
      readImage: (path) => new Promise((done) => { taking.push(path); waiting.push(() => done({ bytes: png(70, 70), mime: 'image/png' })); }),
    });
    return { images, taking, take: () => waiting.shift()?.() };
  }

  it('opens no video that is replaced by a heavier one, gone or no longer wanted as its turn comes', async () => {
    const files: Record<string, FileStat> = Object.fromEntries(['a', 'heavy', 'gone', 'unwanted', 'last'].map((name) => [`${name}.webm`, stat(10)]));
    const { images, taking, take } = stills(files);
    for (const path of Object.keys(files)) images.get(path);
    await vi.waitFor(() => expect(taking).toEqual(['a.webm']));
    files['heavy.webm'] = { mtime: 2, size: MAX_VIDEO_MAP_BYTES + 1 };
    delete files['gone.webm'];
    images.keepOnly(new Set(['a.webm', 'heavy.webm', 'gone.webm', 'last.webm']));
    take();
    await vi.waitFor(() => expect(taking).toEqual(['a.webm', 'last.webm']));
  });

  it('forgets why a video was no image once another takes its place', async () => {
    const files: Record<string, FileStat> = { 'next.webm': stat(MAX_VIDEO_MAP_BYTES + 1) };
    const { images, taking, take } = stills(files);
    images.get('next.webm');
    expect(images.problemOf('next.webm')).toBe('too-large');
    files['next.webm'] = { mtime: 2, size: 10 };
    images.get('next.webm');
    expect([images.problemOf('next.webm'), images.takesStills]).toEqual([null, true]);
    await vi.waitFor(() => expect(taking).toHaveLength(1));
    take();
    await vi.waitFor(() => expect(images.takesStills).toBe(false));
  });

  it('keeps the maps of a saved book until an animated one has its still, while the pages are handed what there is', async () => {
    const files: Record<string, FileStat> = { 'world.webm': stat(10) };
    const taking: (() => void)[] = [];
    const maps = new WorldMaps({
      stat: (path) => files[path] ?? null, read: () => undefined, stored: fakeStoring(), source: () => Promise.resolve(tree('world.webm')),
      readImage: () => new Promise((done) => void taking.push(() => done({ bytes: png(70, 70), mime: 'image/png' }))),
    });
    const forms = new WorldMapForms(maps, new WorldMapSigns(() => 'id'));
    const read = (): boolean => forms.read(new Set(['ana']), new Map(), true, ['ana', 'ben']);
    await vi.waitFor(() => expect(read()).toBe(true));
    expect(forms.of('ana')).toBeNull();
    expect(forms.savedOf('ben')).toBeUndefined();
    await vi.waitFor(() => expect(taking).toHaveLength(1));
    taking[0]!();
    await vi.waitFor(() => { read(); expect(forms.savedOf('ben')?.map).toMatchObject({ width: 70 }); });
    const saved = forms.savedOf('ben');
    // The GM exports the map anew: the book saved meanwhile has the map as it was
    files['world.webm'] = { mtime: 2, size: 11 };
    read();
    expect(forms.of('ana')).toBeNull();
    expect(forms.savedOf('ben')).toBe(saved);
  });

  it('sends an image larger than the store keeps one as its tile pyramid, where one is made', async () => {
    const huge = png(30000, 20000);
    const pyramids = fakeStoring();
    const storing = { ...pyramids, mapRef: async (bytes: Uint8Array<ArrayBuffer>, mime: string) => ({ ...(await pyramids.refOf(bytes, mime, { kind: 'tiles', rank: 0 }))!, tiles: true as const }) };
    const { map, problem } = await read('Maps/Huge.png', { 'Maps/Huge.png': { stat: stat(ASSET_CAPS.image + 1), image: { bytes: huge, mime: 'image/png' } } }, storing);
    expect(map).toMatchObject({ map: { image: { tiles: true }, width: 30000, height: 20000 } });
    expect(problem).toBeNull();
  });

  it('says so where the map or scene chosen shows no image at all', async () => {
    const maps = new WorldMaps({ stat: () => null, readImage: () => Promise.resolve(null), source: () => Promise.resolve('no-image'), read: () => undefined, stored: fakeStoring() });
    const until = Date.now() + 2000;
    while (maps.get() === undefined && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(maps.get()).toBeNull();
    expect(maps.problem()).toBe('no-image');
  });

  it('has a sentence for every reason', () => {
    expect(Object.keys(WORLD_MAP_PROBLEM_TEXT).sort()).toEqual(['missing', 'no-image', 'too-large', 'unreadable', 'unstored']);
  });
});
