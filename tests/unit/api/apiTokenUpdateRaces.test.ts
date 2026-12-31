// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi, TokenChange } from '../../../src/app/api/apiTypes';
import type { TokenAsset } from '../../../src/app/services/AssetService';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

// Workers do not exist in jsdom: pictures come back as they were handed in.
const work = vi.hoisted(() => ({ crop: vi.fn(), fit: vi.fn(), vellum: vi.fn() }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: work.crop, optimizeUpload: work.crop }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  optimizeImage: work.fit, renderVellumImage: work.vellum,
}));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');
const { replaceStoredArt, writeLookPicture } = await import('../../../src/app/services/storedArt');
const { AssetThumbnailService } = await import('../../../src/app/services/AssetThumbnailService');

/** A picture of 4 by 4 told from others by `mark`: a PNG, or a GIF, which is stored under another extension. */
function png(mark: number): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}
const gif = (mark: number): ArrayBuffer => new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 4, 0, 4, 0, 0, 0, 0, mark]).buffer;

const converted = async (file: Blob): Promise<object> => ({ image: new Blob([await file.arrayBuffer()]), thumbnail: new Blob([`thumbnail ${new Uint8Array(await file.arrayBuffer()).at(-1)}`]), preview: null, sourcePreview: null });
const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  for (const mock of Object.values(work)) mock.mockReset();
  work.crop.mockImplementation(converted);
  work.fit.mockImplementation(converted);
  work.vellum.mockImplementation(async () => ({ image: new Blob([`vellum ${work.vellum.mock.calls.length}`]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.3 }));
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

const FRAME = { x: 0, y: 0, side: 1 };
const withWhole = (mark: number): Pick<TokenChange, 'image' | 'whole'> => ({ image: png(mark), whole: { image: png(mark + 100), frame: FRAME } });
/** Both ways new art comes through the API. */
const ART: readonly { readonly way: string; readonly art: (mark: number) => Pick<TokenChange, 'image' | 'whole'> }[] = [
  { way: 'a square picture', art: (mark) => ({ image: png(mark) }) }, { way: 'whole art', art: withWhole },
];

interface Atlas {
  readonly api: AtlasApi;
  readonly app: App;
  readonly files: Map<string, string>;
  readonly id: string;
  readonly token: () => TokenAsset;
  /** The last byte of the file at `path`, which tells the pictures here apart. */
  readonly markAt: (path: string) => Promise<number | undefined>;
  /** Everything in the assets folder, by path, with its content. */
  readonly stored: () => Record<string, string>;
}

/** Atlas with the token Imp, made with `art`. */
async function atlas(art: Pick<TokenChange, 'image' | 'whole'>): Promise<Atlas> {
  const { app, files } = createInMemoryApp();
  apps.push(app);
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collectionId = (await assets.createCollection('Bestiary')).id;
  const api = createAtlasApi(app, () => app, '1.0.0');
  const { id } = await api.libraryTokens.create({ collectionId, name: 'Imp', image: png(0), ...art });
  return {
    api, app, files, id, token: () => assets.loadedTokenAssets().find((token) => token.id === id)!,
    markAt: async (path) => { const file = app.vault.getFileByPath(path); return file ? new Uint8Array(await app.vault.readBinary(file)).at(-1) : undefined; },
    stored: () => Object.fromEntries([...files].filter(([path]) => path.startsWith('atlas-vtt/assets/')).sort()),
  };
}

/** The GM gives the token a new picture in Edit token, as its save stores one: over the square one's file, the whole beside it. */
async function gmSavesPicture({ app, token }: Atlas, whole: boolean): Promise<string | undefined> {
  const assets = AssetService.getInstance(app);
  const { id, name, imagePath, look } = token();
  const picture = whole ? await writeLookPicture(app, 'mine', png(201), 'png') : undefined;
  const { art: _before, ...rest } = look ?? {};
  await replaceStoredArt(app, AssetThumbnailService.getInstance(app, assets), { storedPath: imagePath, name, bytes: png(200), thumbnail: null }, async (stored) => {
    await assets.updateAsset(id, { imagePath: stored.imagePath, look: { ...rest, ...(picture !== undefined && { art: { picture, scale: 1.1, x: 0, y: 0 } }) } });
    return undefined;
  });
  return picture;
}

describe.each(ART)('an update with $way while the GM saves the token', ({ art }) => {
  it.each([
    { when: 'while the picture is converted', step: 'crop' as const, whole: true }, { when: 'while the picture is converted', step: 'crop' as const, whole: false },
    { when: 'while the vellum is painted', step: 'vellum' as const, whole: true }, { when: 'while the vellum is painted', step: 'vellum' as const, whole: false },
  ])('keeps the picture the GM chose $when (with its whole art: $whole), and makes the rest of the change', async ({ step, whole }) => {
    const vault = await atlas(art(1));
    const { api, id, token, markAt, files } = vault;
    let picture: string | undefined;
    const original = work[step].getMockImplementation()!;
    work[step].mockImplementationOnce(async (file: Blob) => {
      picture = await gmSavesPicture(vault, whole);
      return original(file);
    });
    await api.libraryTokens.update(id, { ...art(2), name: 'Imp lord', look: { colour: '#b00020' } });
    expect(token()).toMatchObject({ name: 'Imp lord', look: { colour: '#b00020' } });
    expect(await markAt(token().imagePath)).toBe(200);
    expect(token().look?.art?.picture).toBe(picture);
    if (picture !== undefined) expect(await markAt(picture)).toBe(201);
    // Nothing of the call's own art is left, whole or square.
    for (const path of files.keys()) if (path.startsWith('atlas-vtt/assets/')) expect([2, 102], path).not.toContain(await markAt(path));
  });

  it('puts its art into a look the GM changed otherwise, and keeps that change', async () => {
    const { api, app, id, token, markAt } = await atlas(art(1));
    work.crop.mockImplementationOnce(async (file: Blob) => {
      await AssetService.getInstance(app).updateAsset(id, { look: { ...token().look, over: { at: 40, width: 120 }, ring: 'atlas:oak', depth: false } });
      return converted(file);
    });
    await api.libraryTokens.update(id, art(2));
    expect(token().look).toMatchObject({ over: { at: 40, width: 120 }, ring: 'atlas:oak', depth: false });
    expect(await markAt(token().imagePath)).toBe(2);
    const { art: whole } = token().look!;
    expect(whole && await markAt(whole.picture)).toBe(art(2).whole ? 102 : undefined);
  });
});

describe.each(ART)('an update with $way as the GM\'s save writes the very same file', ({ art }) => {
  /** Has `act` run as the picture's file is read for the `nth` time from now on, after its bytes were read or before. */
  function atRead({ app, token }: Atlas, nth: number, when: 'before' | 'after', act: () => Promise<unknown>): { readonly reads: () => number } {
    const { imagePath } = token();
    const read = vi.mocked(app.vault.readBinary).getMockImplementation()!;
    let reads = 0;
    vi.spyOn(app.vault, 'readBinary').mockImplementation(async (file) => {
      if (file.path !== imagePath || ++reads !== nth) return read(file);
      if (when === 'before') await act();
      const bytes = await read(file);
      if (when === 'after') await act();
      return bytes;
    });
    return { reads: () => reads };
  }
  /** How often one update reads the token's picture: for what it replaces, twice to see that it is still that, and right before the write. */
  const READS = 4;

  it.each([1, 2, 3, READS])('keeps a picture that arrives as the call reads the old one for the %i. time, by whoever wrote it', async (nth) => {
    const vault = await atlas(art(1));
    const { api, app, id, token, markAt } = vault;
    const { imagePath } = token();
    // At the first read the call only learns what is there: art that arrives with it is what it replaces.
    const { reads } = atRead(vault, nth, nth === 1 ? 'after' : 'before', () => app.vault.modifyBinary(app.vault.getFileByPath(imagePath)!, png(200)));
    await api.libraryTokens.update(id, { ...art(2), name: 'Imp lord' });
    expect(reads()).toBeGreaterThanOrEqual(nth);
    expect(await markAt(token().imagePath)).toBe(200);
    expect(token().name).toBe('Imp lord');
    // The whole art of the call would be drawn in place of the GM's picture.
    const { art: drawn } = token().look ?? {};
    if (drawn) expect(await markAt(drawn.picture)).not.toBe(102);
  });

  it.each([true, false])('keeps the GM\'s save that starts once the bytes were read for the last time (with its whole art: %s)', async (whole) => {
    const vault = await atlas(art(1));
    const { api, id, token, markAt } = vault;
    let saved: Promise<string | undefined> | null = null;
    // Not waited for: Edit token writes on its own.
    const { reads } = atRead(vault, READS, 'after', async () => { saved = gmSavesPicture(vault, whole); });
    await api.libraryTokens.update(id, art(2));
    const picture = await saved!;
    expect(reads()).toBeGreaterThanOrEqual(READS);
    expect(await markAt(token().imagePath)).toBe(200);
    expect(token().look?.art?.picture).toBe(picture);
    if (picture !== undefined) expect(await markAt(picture)).toBe(201);
  });
});

describe('an update whose record cannot be stored', () => {
  const failing = (app: App, when: (changes: object) => boolean): void => {
    const assets = AssetService.getInstance(app);
    const update = assets.updateAsset.bind(assets);
    vi.spyOn(assets, 'updateAsset').mockImplementation(async (id, changes) => {
      if (when(changes)) throw new Error('Disk full');
      return update(id, changes);
    });
  };

  it.each([...ART, { way: 'a picture of another format', art: (mark: number) => ({ image: gif(mark) }) }])('leaves the token its art, thumbnail and record ($way)', async ({ art }) => {
    const { api, app, id, token, stored } = await atlas(withWhole(1));
    const before = { token: token(), files: stored() };
    failing(app, (changes) => 'imagePath' in changes);
    await expect(api.libraryTokens.update(id, { ...art(2), name: 'Imp lord' })).rejects.toThrow('Disk full');
    expect(token()).toEqual(before.token);
    expect(stored()).toEqual(before.files);
  });

  it('puts the index back where its save fails once the change is in it', async () => {
    const { api, app, id, token, stored } = await atlas(withWhole(1));
    const before = { token: token(), files: stored() };
    const assets = AssetService.getInstance(app);
    const update = assets.updateAsset.bind(assets);
    vi.spyOn(assets, 'updateAsset').mockImplementationOnce(async (each, changes) => {
      await update(each, changes);
      throw new Error('Disk full');
    });
    await expect(api.libraryTokens.update(id, { ...withWhole(2), name: 'Imp lord' })).rejects.toThrow('Disk full');
    expect({ ...token(), modifiedAt: 0 }).toEqual({ ...before.token, modifiedAt: 0 });
    expect(stored()).toEqual(before.files);
  });

  it.each([[true, false], [false, true]])('leaves a token a player character or none as it was (%s) where the save of the other fails', async (was, asked) => {
    const { api, app, id, token } = await atlas(withWhole(1));
    await api.libraryTokens.update(id, { playerCharacter: was });
    const assets = AssetService.getInstance(app);
    const update = assets.updateAsset.bind(assets);
    vi.spyOn(assets, 'updateAsset').mockImplementationOnce(async (each, changes) => {
      await update(each, changes);
      throw new Error('Disk full');
    });
    await expect(api.libraryTokens.update(id, { playerCharacter: asked })).rejects.toThrow('Disk full');
    expect(token().playerCharacter === true).toBe(was);
  });

  it('takes back only what still holds its own change: a picture the GM saved while the record was written stays with its whole art', async () => {
    const vault = await atlas(withWhole(1));
    const { api, app, id, token, markAt } = vault;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const write = vi.mocked(app.vault.process).getMockImplementation()!;
    let saved: Promise<string | undefined> | null = null;
    // The record's file is written once the index has the change; while it is, the GM's save enters the index and waits behind it.
    vi.mocked(app.vault.process).mockImplementation(async (file, change) => {
      if (saved || !file.path.includes(id)) return write(file, change);
      saved = gmSavesPicture(vault, true);
      await vi.waitFor(() => expect(token().look?.art?.picture).toContain('look-mine'));
      throw Object.assign(new Error('Disk full'), { code: 'ENOSPC' });
    });
    await expect(api.libraryTokens.update(id, withWhole(2))).rejects.toThrow();
    const picture = await saved!;
    expect(await markAt(token().imagePath)).toBe(200);
    expect(token().look?.art?.picture).toBe(picture);
    expect(await markAt(picture!)).toBe(201);
  });

  it.each<[string, object, object, (look: TokenLook | undefined) => TokenLook, TokenLook | undefined]>([
    ['its colour out of a look whose ring the GM changed', { ring: 'atlas:oak' }, { look: { colour: '#112233' } }, (look) => ({ ...look, ring: 'atlas:iron' }), { ring: 'atlas:iron' }],
    ['what it took away, beside the ring the GM chose', { ring: 'atlas:oak', colour: '#112233' }, { look: null }, (look) => ({ ...look, ring: 'atlas:iron' }), { ring: 'atlas:iron', colour: '#112233' }],
    ['all of a look the token did not have', {}, { look: { ring: 'atlas:oak', colour: '#112233' } }, () => ({ colour: '#112233' }), undefined],
  ])('takes back %s while the record was written', async (_, had, update, gm, left) => {
    const vault = await atlas(withWhole(1));
    const { api, app, id, token } = vault;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const assets = AssetService.getInstance(app);
    await assets.updateAsset(id, { look: Object.keys(had).length > 0 ? had : undefined });
    const write = vi.mocked(app.vault.process).getMockImplementation()!;
    let saved: Promise<void> | null = null;
    vi.mocked(app.vault.process).mockImplementation(async (file, change) => {
      if (saved || !file.path.includes(id)) return write(file, change);
      saved = assets.updateAsset(id, { look: gm(token().look) });
      throw Object.assign(new Error('Disk full'), { code: 'ENOSPC' });
    });
    await expect(api.libraryTokens.update(id, update)).rejects.toThrow();
    await saved!;
    expect(token().look).toEqual(left);
  });

  it('takes its whole art back out of a look whose ring the GM changed while the record was written', async () => {
    const vault = await atlas(withWhole(1));
    const { api, app, id, token, markAt } = vault;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const assets = AssetService.getInstance(app);
    const write = vi.mocked(app.vault.process).getMockImplementation()!;
    let saved: Promise<void> | null = null;
    vi.mocked(app.vault.process).mockImplementation(async (file, change) => {
      if (saved || !file.path.includes(id)) return write(file, change);
      saved = assets.updateAsset(id, { look: { ...token().look, ring: 'atlas:iron' } });
      await vi.waitFor(() => expect(token().look?.ring).toBe('atlas:iron'));
      throw Object.assign(new Error('Disk full'), { code: 'ENOSPC' });
    });
    await expect(api.libraryTokens.update(id, withWhole(2))).rejects.toThrow();
    await saved!;
    expect(token().look?.ring).toBe('atlas:iron');
    expect(await markAt(token().imagePath)).toBe(1);
    expect(await markAt(token().look!.art!.picture)).toBe(101);
  });

  it('never puts the old picture over one stored since', async () => {
    const vault = await atlas(withWhole(1));
    const { api, app, id, token, markAt } = vault;
    failing(app, (changes) => 'name' in changes);
    const { imagePath } = token();
    let written = false;
    interceptWrites(app.vault, 'modifyBinary', () => { written = true; });
    const assets = AssetService.getInstance(app);
    const thumbnails = AssetThumbnailService.getInstance(app, assets);
    const thumbnail = thumbnails.tryThumbnailForImage.bind(thumbnails);
    vi.spyOn(thumbnails, 'tryThumbnailForImage').mockImplementationOnce(async (...args) => {
      expect(written).toBe(true);
      await app.vault.modifyBinary(app.vault.getFileByPath(imagePath)!, png(200));
      return thumbnail(...args);
    });
    await expect(api.libraryTokens.update(id, { ...withWhole(2), name: 'Imp lord' })).rejects.toThrow('Disk full');
    expect(await markAt(imagePath)).toBe(200);
  });
});
