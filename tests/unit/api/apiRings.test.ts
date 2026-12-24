// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import { PICTURE_LIMITS } from '../../../src/app/api/apiLookTypes';
import type { Measure } from '../../../src/app/ringPanel/import/importRings';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const FOLDER = 'atlas-vtt/rings';

/** A PNG's first bytes, `width` by `height`, and `mark` after them so two pictures differ. */
function png(width = 4, height = 4, mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, width, 0, 0, 0, height]);
  bytes[33] = mark;
  return bytes.buffer;
}

/** What the opening finder would say: an opening for any picture but a 1×1 one, which is solid. */
const measure = vi.fn<Measure>(async ({ picture }) => {
  const header = new Uint8Array(await picture.arrayBuffer());
  return header[19] === 1 ? { found: null } : { found: { opening: { x: 0, y: 0.1, radius: 0.6 }, span: 1.4, aspect: 1 } };
});

const libraries: App[] = [];
afterEach(() => {
  for (const app of libraries.splice(0)) RingLibrary.forApp(app).destroy();
  measure.mockClear();
});

async function atlas(): Promise<{ api: AtlasApi; app: App; files: Map<string, string>; unload: () => void }> {
  const { app, files } = createInMemoryApp();
  libraries.push(app);
  await RingLibrary.forApp(app).load();
  let running: App | null = app;
  const api = createAtlasApi(app, () => running, '1.0.0', { openAssetManager: () => undefined, openStartPage: async () => null, measureRing: measure });
  return { api, app, files, unload: () => { running = null; } };
}

const ringFiles = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith(`${FOLDER}/`)).sort();

describe('rings', () => {
  it('lists the built-in rings with addresses a page can draw, frozen, the same list while nothing changed', async () => {
    const { api } = await atlas();
    const list = api.rings.list();
    expect(list.map((ring) => ring.id)).toEqual(['atlas:iron', 'atlas:iron-slim', 'atlas:wood', 'atlas:wood-slim', 'atlas:oak']);
    expect(list[0]).toMatchObject({ builtIn: true, animated: false, colouring: 'recolour' });
    expect(list[0]!.picture).toMatch(/token-ring/);
    expect(Object.isFrozen(list) && Object.isFrozen(list[0]) && Object.isFrozen(list[0]!.opening)).toBe(true);
    expect(api.rings.list()).toBe(list);
    expect(api.rings.defaultId()).toBe('atlas:iron');
  });

  it('adds a ring with its pictures beside its file, finding its opening where none is given', async () => {
    const { api, files } = await atlas();
    const changes = vi.fn();
    api.rings.onChange(changes);
    const ring = await api.rings.add({ name: 'Gilded', picture: png(4, 6), background: png(4, 4, 7), tags: ['gold', 'gold', ' noble '], author: 'Ring Studio', licence: 'CC BY 4.0' });

    expect(measure).toHaveBeenCalledTimes(1);
    expect(ring).toMatchObject({ name: 'Gilded', builtIn: false, tags: ['gold', 'noble'], opening: { x: 0, y: 0.1, radius: 0.6 }, span: 1.4, aspect: 1, author: 'Ring Studio', licence: 'CC BY 4.0' });
    expect(ring.background).toBeTypeOf('string');
    expect(api.rings.list().at(-1)).toEqual(ring);
    expect(ringFiles(files)).toHaveLength(3);
    expect(changes).toHaveBeenCalled();

    // An opening given is taken as it is, and the picture's proportions read from its header.
    const given = await api.rings.add({ name: 'Tall', picture: png(4, 6), opening: { x: 0, y: 0, radius: 0.5 }, span: 2 });
    expect(measure).toHaveBeenCalledTimes(1);
    expect(given).toMatchObject({ opening: { x: 0, y: 0, radius: 0.5 }, span: 2, aspect: 1.5 });
  });

  it('refuses what is no ring, writing nothing', async () => {
    const { api, files } = await atlas();
    const refused: [unknown, string][] = [
      [null, 'no object'],
      [{ name: ' ', picture: png() }, 'name'],
      [{ name: 'x'.repeat(121), picture: png() }, 'name'],
      [{ name: 'Solid', picture: png(1, 1) }, 'no see-through opening'],
      [{ name: 'Text', picture: new TextEncoder().encode('no picture').buffer }, 'picture is no PNG'],
      [{ name: 'Huge', picture: new Uint8Array(PICTURE_LIMITS.still + 1).fill(0).map((_, i) => (i < 8 ? [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10][i]! : 0)).buffer }, 'more than'],
      [{ name: 'Nowhere', picture: { path: 'missing.png' } }, 'names no picture'],
      [{ name: 'Wide', picture: png(), span: 4 }, 'span'],
      [{ name: 'Odd', picture: png(), colouring: 'gold' }, 'colouring'],
      [{ name: 'Many', picture: png(), tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, 'tags'],
    ];
    for (const [input, message] of refused) await expect(api.rings.add(input as never)).rejects.toThrow(message);
    expect(ringFiles(files)).toEqual([]);
  });

  it('changes the ring of a source in place, once however many calls come at once', async () => {
    const { api } = await atlas();
    const first = await api.rings.add({ name: 'Gilded', picture: png(), opening: { x: 0, y: 0, radius: 0.6 }, source: 'ring-studio:gilded' });
    const again = await Promise.all([1, 2, 3].map((mark) => api.rings.add({ name: `Gilded ${mark}`, picture: png(4, 4, mark), opening: { x: 0, y: 0, radius: 0.6 }, source: 'ring-studio:gilded' })));
    expect(again.map((ring) => ring.id)).toEqual([first.id, first.id, first.id]);
    expect(api.rings.list().filter((ring) => !ring.builtIn)).toEqual([expect.objectContaining({ id: first.id, name: 'Gilded 3' })]);
  });

  it('updates an own ring, null for no ring, and refuses a built-in one', async () => {
    const { api, files } = await atlas();
    const ring = await api.rings.add({ name: 'Gilded', picture: png(), background: png(4, 4, 2), opening: { x: 0, y: 0, radius: 0.6 } });
    const before = ringFiles(files);
    const changed = await api.rings.update(ring.id, { name: 'Gilt', picture: png(4, 4, 9), background: null, colouring: 'none' });
    expect(changed).toMatchObject({ id: ring.id, name: 'Gilt', colouring: 'none', opening: { y: 0.1 } });
    expect(changed!.background).toBeUndefined();
    expect(ringFiles(files)).toHaveLength(2);
    expect(ringFiles(files)).not.toEqual(before);
    await expect(api.rings.update('ring_none', { name: 'x' })).resolves.toBeNull();
    await expect(api.rings.update('atlas:oak', { name: 'Mine' })).rejects.toThrow('built in');
    await expect(api.rings.update(ring.id, { span: 0 })).rejects.toThrow('span');
  });

  it('removes an own ring and its pictures, and leaves a built-in one', async () => {
    const { api, files } = await atlas();
    const ring = await api.rings.add({ name: 'Gilded', picture: png(), opening: { x: 0, y: 0, radius: 0.6 } });
    await api.rings.remove(ring.id);
    await api.rings.remove('atlas:iron');
    expect(api.rings.list().map((each) => each.id)).not.toContain(ring.id);
    expect(api.rings.list()).toHaveLength(5);
    expect(ringFiles(files)).toEqual([]);
  });

  it('keeps calling other listeners when one throws, and stops them all when Atlas unloads', async () => {
    const { api, unload } = await atlas();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const told = vi.fn();
    api.rings.onChange(() => { throw new Error('a plugin\'s own mistake'); });
    api.rings.onChange(told);
    await api.rings.add({ name: 'One', picture: png(), opening: { x: 0, y: 0, radius: 0.6 } });
    expect(told).toHaveBeenCalled();
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
    unload();
    expect(api.rings.list()).toEqual([]);
    await expect(api.rings.add({ name: 'Two', picture: png() })).rejects.toThrow('unloaded');
  });

  it('writes nothing of a ring whose measuring outlives Atlas', async () => {
    const { api, files, unload } = await atlas();
    measure.mockImplementationOnce(async () => {
      unload();
      return { found: { opening: { x: 0, y: 0, radius: 0.6 }, span: 1 } };
    });
    await expect(api.rings.add({ name: 'Late', picture: png() })).rejects.toThrow('unloaded');
    expect(ringFiles(files)).toEqual([]);
  });
});

/** A PNG that moves (APNG): its animation chunk comes before its image data. */
function apng(): ArrayBuffer {
  const bytes = new Uint8Array(new ArrayBuffer(53));
  bytes.set(new Uint8Array(png(), 0, 33));
  bytes.set([0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0], 33);
  return bytes.buffer;
}
const webm = (): ArrayBuffer => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]).buffer;

describe('a ring\'s pictures', () => {
  it('take a still where the ring asks for one, handed in or in the vault, and a moving picture only as its animation', async () => {
    const { api, app, files } = await atlas();
    await app.vault.createBinary('Art/moving.png', apng());
    await app.vault.createBinary('Art/moving.webm', webm());
    const opening = { x: 0, y: 0, radius: 0.6 };
    for (const picture of [webm(), apng(), { path: 'Art/moving.png' }, { path: 'Art/moving.webm' }]) {
      await expect(api.rings.add({ name: 'Still', picture, opening })).rejects.toThrow('picture is a moving picture');
      await expect(api.rings.add({ name: 'Still', picture: png(), shape: picture, opening })).rejects.toThrow('shape is a moving picture');
      await expect(api.rings.add({ name: 'Still', picture: png(), background: picture, opening })).rejects.toThrow('background is a moving picture');
    }
    expect(ringFiles(files)).toEqual([]);

    const moving = await api.rings.add({ name: 'Moving', picture: png(), animation: webm(), opening });
    expect(moving.animated).toBe(true);
    await expect(api.rings.update(moving.id, { picture: apng() })).rejects.toThrow('picture is a moving picture');
  });

  it('are held to the same size handed in or in the vault', async () => {
    const { api, app, files } = await atlas();
    const large = new Uint8Array(PICTURE_LIMITS.still + 1);
    large.set(new Uint8Array(png()));
    await app.vault.createBinary('Art/large.png', large.buffer);
    const opening = { x: 0, y: 0, radius: 0.6 };
    for (const picture of [large.buffer, { path: 'Art/large.png' }]) await expect(api.rings.add({ name: 'Large', picture, opening })).rejects.toThrow(`more than ${PICTURE_LIMITS.still}`);
    // A still in the place of the animation is held to a still's size, and a file replaced after the call to its new bytes.
    for (const animation of [large.buffer, { path: 'Art/large.png' }]) await expect(api.rings.add({ name: 'Large', picture: png(), animation, opening })).rejects.toThrow(`more than ${PICTURE_LIMITS.still}`);
    await app.vault.createBinary('Art/grows.png', png());
    vi.spyOn(app.vault, 'readBinary').mockResolvedValueOnce(large.buffer);
    await expect(api.rings.add({ name: 'Grows', picture: { path: 'Art/grows.png' }, opening })).rejects.toThrow(`more than ${PICTURE_LIMITS.still}`);
    expect(ringFiles(files)).toEqual([]);
  });

  it('take an opening anywhere within the picture, a tall one\'s too', async () => {
    const { api } = await atlas();
    const tall = await api.rings.add({ name: 'Tall', picture: png(4, 8), opening: { x: 0, y: 1.2, radius: 0.7 } });
    expect(tall).toMatchObject({ aspect: 2, opening: { y: 1.2 } });
    await expect(api.rings.update(tall.id, { opening: { x: 0, y: -1.8, radius: 0.5 } })).resolves.toMatchObject({ opening: { y: -1.8 } });
    await expect(api.rings.update(tall.id, { opening: { x: 0, y: 2.5, radius: 0.5 } })).rejects.toThrow('opening');
    await expect(api.rings.add({ name: 'Square', picture: png(), opening: { x: 0, y: 1.2, radius: 0.5 } })).rejects.toThrow('opening');
  });
});
