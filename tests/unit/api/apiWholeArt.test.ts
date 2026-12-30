// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi, WholeArt } from '../../../src/app/api/apiTypes';
import type { TokenAsset } from '../../../src/app/services/AssetService';
import type { FramePlacement } from '../../../src/app/imageProcessing/imageJob';
import { cropReset, zoomedTo } from '../../../src/app/packages/components/asset-manager/token-creator/cropMath';
import { cardArt } from '../../../src/app/ringPanel/cardArt';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { layOutLook, type LookBox } from '../../../src/app/tokenLooks/lookLayout';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { resolveShownLook, type RingOf } from '../../../src/app/tokenLooks/resolveLook';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { installLookSource } from '../../../src/app/tokenLooks/lookSource';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

// Workers do not exist in jsdom: pictures come back as they were handed in, each vellum as a picture that leaves 30 % clear.
const work = vi.hoisted(() => ({ crop: vi.fn(), fit: vi.fn(), frame: vi.fn(), vellum: vi.fn() }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: work.crop, optimizeUpload: work.crop }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  optimizeImage: work.fit, renderFramedImage: work.frame, renderVellumImage: work.vellum,
}));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');

/** A PNG's header, `mark` telling one picture from another. */
function png(width = 4, height = width, mark = 0, length = 34): ArrayBuffer {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  bytes[33] = mark;
  return bytes.buffer;
}
/** A PNG that moves: its animation chunk comes before its image data. */
function apng(): ArrayBuffer {
  const bytes = new Uint8Array(png(4, 4, 0, 53));
  bytes.set([0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0], 33);
  return bytes.buffer;
}

const converted = async (file: Blob): Promise<object> => ({ image: new Blob([await file.arrayBuffer()]), thumbnail: new Blob(['thumbnail']), preview: null, sourcePreview: null });
const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  for (const mock of Object.values(work)) mock.mockReset();
  work.crop.mockImplementation(converted);
  work.fit.mockImplementation(converted);
  work.frame.mockImplementation(converted);
  work.vellum.mockImplementation(async () => ({ image: new Blob([`vellum ${work.vellum.mock.calls.length}`]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.3 }));
});
afterEach(() => {
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

interface Atlas {
  readonly api: AtlasApi;
  readonly app: App;
  readonly files: Map<string, string>;
  readonly collection: string;
  readonly unload: () => void;
  readonly token: (name: string) => TokenAsset;
}

async function atlas(): Promise<Atlas> {
  const { app, files } = createInMemoryApp();
  apps.push(app);
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  let running: App | null = app;
  return {
    api: createAtlasApi(app, () => running, '1.0.0'), app, files, collection, unload: () => { running = null; },
    token: (name) => assets.loadedTokenAssets().find((token) => token.name === name)!,
  };
}

const lookFiles = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/look-')).sort();
const assetFiles = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/')).sort();

/** A medium token on a 70 px grid, as the canvas hands it to `layOutLook`. */
const FOOTPRINT = { diameter: computeTokenPixelSize(70, 1), inset: computeTokenStrokeWidth(70) };

/** Where the map draws the art of a token with `look`, whose picture is `size`. */
function artBox(look: TokenLook, size: { width: number; height: number }, ringOf: RingOf = shownBuiltInRing): LookBox {
  const { parts } = layOutLook(resolveShownLook({ look }, null, IRON_RING_ID, ringOf), FOOTPRINT, size);
  return parts.find((part) => part.part === 'art')!.box;
}

/** The square `frame` of art drawn in `box`, on the map. */
const squareIn = (box: LookBox, { x, y, side }: WholeArt['frame']): LookBox => ({ x: box.x + x * box.width, y: box.y + y * box.width, width: side * box.width, height: side * box.width });
/** The square picture of which the map draws the middle 80 % in `box`. */
const pictureOf = (box: LookBox): LookBox => ({ x: box.x - box.width / 8, y: box.y - box.height / 8, width: box.width / 0.8, height: box.height / 0.8 });

const withoutWhole = ({ art: _whole, ...look }: TokenLook): TokenLook => look;

/** Adds a ring of the GM's own whose picture loads, as in a running Atlas. */
async function ownRing({ api, app }: Atlas, ring: { opening: { x: number; y: number; radius: number }; span: number }): Promise<{ id: string; ringOf: RingOf }> {
  const { id } = await api.rings.add({ name: 'Own', picture: png(8), ...ring });
  const ringOf: RingOf = (each) => RingLibrary.forApp(app).get(each)?.shown ?? null;
  const none = (): (() => void) => () => undefined;
  onTestFinished(installLookSource(new TokenLookResolver({
    libraryTokens: () => [], onLibraryChange: none, ring: ringOf, onRingsChange: none, defaultRing: () => IRON_RING_ID, onDefaultRingChange: none, vaultUrl: (path) => `app://${path}`,
  })));
  return { id, ringOf };
}

function expectSameBox(actual: LookBox, wanted: LookBox): void {
  // A twentieth of a pixel on a 70 px grid: looks are stored to a ten-thousandth of a token.
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(actual[key] - wanted[key]), key).toBeLessThan(0.05);
}

const WIDE = { width: 400, height: 200 };
const TALL = { width: 300, height: 700 };
const whole = (size: { width: number; height: number }, frame: WholeArt['frame']): WholeArt => ({ image: png(size.width, size.height, 7), frame });

describe('a token made with the whole art its picture is a square of', () => {
  it('is what Create tokens stores: the whole art, cropped by the ring, vellum made from it, and depth', async () => {
    const { api, files, collection, token } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(WIDE, { x: 0.25, y: 0, side: 0.5 }) });
    const { look, imagePath } = token('Imp');
    expect(look).toEqual({
      depth: true, art: { picture: expect.stringMatching(/\/look-Imp_/), scale: expect.any(Number), x: 0, y: 0 },
      background: { picture: expect.stringMatching(/\/look-Imp_vellum_/), vellum: true, auto: true },
    });
    expect(look!.art!.picture).not.toBe(imagePath);
    expect(lookFiles(files)).toHaveLength(2);
    expect(work.fit).toHaveBeenCalledWith(expect.any(Blob), expect.objectContaining({ maxWidth: 1024, maxHeight: 1024 }), expect.anything());
    // The vellum is painted from the whole art, not from the square one.
    expect(new Uint8Array(await (work.vellum.mock.calls[0]![0] as Blob).arrayBuffer())[33]).toBe(7);
  });

  it.each([
    { art: 'wide', size: WIDE, frame: { x: 0.3, y: 0.02, side: 0.45 } },
    { art: 'tall', size: TALL, frame: { x: -0.1, y: 1.2, side: 1.3 } },
    { art: 'framed past every edge', size: WIDE, frame: { x: -0.2, y: -0.5, side: 1.5 } },
  ])('lies with its frame just where the square picture lies in the ring ($art)', async ({ size, frame }) => {
    const { api, collection, token } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(size, frame) });
    const { look } = token('Imp');
    const { art: _art, ...plain } = look!;
    expectSameBox(squareIn(artBox(look!, size), frame), pictureOf(artBox(plain, { width: 1, height: 1 })));
  });

  it('as long as a look can say zooms out in Edit token about the middle of the ring, until all of it is in there', async () => {
    const { api, collection, token } = await atlas();
    const side = 200;
    const size = { width: 200, height: 541 };
    // 542 px of it would be 3 token diameters, which 200 px of the frame make 1.107 of; the frame lies on the figure's head.
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(size, { x: 0, y: 0, side: side / size.width }) });
    const { art } = token('Imp').look!;
    expect(art!.scale).toBeGreaterThan(2.99);

    const stored = { file: null, storedRing: true, storedArt: { art: art!, url: 'app://whole', size } };
    const card = { ...stored, ...cropReset(stored, true) };
    const out = zoomedTo(card, true, 0);
    const aspect = size.height / size.width;
    const head = (crop: typeof out): number => crop.imagePosition.y - (crop.imageScale * aspect) / 2 + crop.imageScale / 2;
    expect(head(card)).toBeCloseTo(0, 3);
    expect(head(out)).toBeCloseTo(0, 3);
    // The well is 1 wide, the ring's opening some 0.63 of it.
    expect(out.imageScale * aspect).toBeCloseTo(0.5, 3);
  });

  it('opens in Edit token where it lies, and is saved there again', async () => {
    const { api, collection, token } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(TALL, { x: 0.1, y: 0.4, side: 0.9 }) });
    const art = token('Imp').look!.art!;
    const crop = cropReset({ file: null, storedRing: true, storedArt: { art, url: 'app://whole', size: TALL } }, true);
    expect(cardArt(art.picture, crop.imageScale, crop.imagePosition, TALL, true)).toEqual(art);
  });

  it('fits the opening of an own ring as the square picture does', async () => {
    const vault = await atlas();
    const { api, collection, token } = vault;
    const { id, ringOf } = await ownRing(vault, { opening: { x: 0.1, y: -0.1, radius: 0.5 }, span: 1.4 });
    const frame = { x: 0.3, y: 0.02, side: 0.45 };
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), look: { ring: id }, whole: whole(WIDE, frame) });
    const { look } = token('Imp');
    expectSameBox(squareIn(artBox(look!, WIDE, ringOf), frame), pictureOf(artBox(withoutWhole(look!), { width: 1, height: 1 }, ringOf)));
  });

  it('without a ring lies as in iron, which libraryTokens.ring() answers then', async () => {
    const { api, collection, token } = await atlas();
    const art = whole(WIDE, { x: 0.3, y: 0.02, side: 0.45 });
    await api.libraryTokens.create({ collectionId: collection, name: 'Bare', image: png(), look: { ring: null }, whole: art });
    await api.libraryTokens.create({ collectionId: collection, name: 'Ringed', image: png(), whole: art });
    const [bare, ringed] = [token('Bare').look!, token('Ringed').look!];
    expect(bare.ring).toBeNull();
    expect(bare).not.toHaveProperty('background');
    expect({ ...bare.art, picture: '' }).toEqual({ ...ringed.art, picture: '' });
  });
});

describe('whole art longer or shorter than a look can say', () => {
  /** All of the art as the map shows it, by where it was drawn into the square that stands for it. */
  function drawnBox(look: TokenLook, size: { width: number; height: number }, ringOf?: RingOf): LookBox {
    const { centerX, centerY, width } = work.frame.mock.lastCall![1] as FramePlacement;
    const square = artBox(look, { width: 1, height: 1 }, ringOf);
    const side = width * square.width;
    const height = (side * size.height) / size.width;
    return { x: square.x + centerX * square.width - side / 2, y: square.y + centerY * square.width - height / 2, width: side, height };
  }

  it.each([
    { art: 'a long spear, the token at its left end', frame: { x: 0, y: 0.1, side: 0.2 }, scale: 3 },
    { art: 'a long spear, the token at its middle', frame: { x: 0.4, y: 0.1, side: 0.2 }, scale: 3 },
    { art: 'a figure far smaller than its frame', frame: { x: -1, y: -1.2, side: 3 }, scale: 0.5 },
  ])('keeps its size and place in the ring ($art)', async ({ frame, scale }) => {
    const { api, collection, token } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(WIDE, frame) });
    const { look } = token('Imp');
    expect(look!.art!.scale).toBe(scale);
    expect(work.fit).not.toHaveBeenCalled();
    expectSameBox(squareIn(drawnBox(look!, WIDE), frame), pictureOf(artBox(withoutWhole(look!), { width: 1, height: 1 })));
  });

  it('loses only its far end: what is kept begins where the art does, and is as long as a look can say', async () => {
    const { api, collection, token } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(WIDE, { x: 0, y: 0.1, side: 0.2 }) });
    const { look } = token('Imp');
    const kept = artBox(look!, { width: 1, height: 1 });
    const all = drawnBox(look!, WIDE);
    expect(kept.x).toBeCloseTo(all.x, 1);
    expect(kept.width).toBeCloseTo(3 * 70, 5);
    expect(all.width).toBeGreaterThan(kept.width + 100);
  });

  it('is taken in a wide ring of the GM\'s own, whose opening lies off the middle', async () => {
    const vault = await atlas();
    const { api, collection, token } = vault;
    const { id, ringOf } = await ownRing(vault, { opening: { x: 0.1, y: -0.1, radius: 0.8 }, span: 2 });
    // A figure followed three fifths of the square's side around it.
    const frame = { x: 0.27, y: 0.27, side: 0.6 };
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), look: { ring: id }, whole: whole({ width: 1000, height: 1000 }, frame) });
    const { look } = token('Imp');
    expect(look!.art!.scale).toBe(3);
    const all = drawnBox(look!, { width: 1, height: 1 }, ringOf);
    expect(all.width / 70).toBeGreaterThan(3.3);
    expectSameBox(squareIn(all, frame), pictureOf(artBox(withoutWhole(look!), { width: 1, height: 1 }, ringOf)));
  });
});

describe('an update with whole art', () => {
  it('takes the place of the whole art and vellum the token had, whose pictures go to the trash; what else the GM chose stays', async () => {
    const { api, app, files, collection, token } = await atlas();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(WIDE, { x: 0.25, y: 0, side: 0.5 }) });
    const { depth: _depth, ...old } = token('Imp').look!;
    await AssetService.getInstance(app).updateAsset(id, { look: { ...old, over: { at: 0, width: 90 } } });
    await api.libraryTokens.update(id, { image: png(4, 4, 1), whole: whole(TALL, { x: 0, y: 0, side: 1 }) });
    const { look } = token('Imp');
    expect(look).toEqual({ over: { at: 0, width: 90 }, art: expect.any(Object), background: expect.objectContaining({ vellum: true, auto: true }) });
    expect(look!.art!.picture).not.toBe(old.art!.picture);
    expect(lookFiles(files)).toEqual([look!.art!.picture, (look!.background as { picture: string }).picture].sort());
  });

  it('gives see-through art vellum by itself where the token had none, but not over None', async () => {
    const { api, app, collection, token } = await atlas();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() });
    const change = { image: png(), whole: whole(WIDE, { x: 0.25, y: 0, side: 0.5 }) };
    const assets = AssetService.getInstance(app);
    await assets.updateAsset(id, { look: { depth: true } });
    await api.libraryTokens.update(id, change);
    expect(token('Imp').look!.background).toMatchObject({ vellum: true, auto: true });
    await assets.updateAsset(id, { look: { depth: true, background: null } });
    await api.libraryTokens.update(id, change);
    expect(token('Imp').look!.background).toBeNull();
  });

  it('goes without it once new art comes without it', async () => {
    const { api, files, collection, token } = await atlas();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: whole(WIDE, { x: 0.25, y: 0, side: 0.5 }) });
    await api.libraryTokens.update(id, { image: png(4, 4, 1) });
    const { look } = token('Imp');
    expect(look).toEqual({ depth: true, background: expect.any(Object) });
    expect(lookFiles(files)).toEqual([(look!.background as { picture: string }).picture]);
  });

  it('leaves the whole art the GM gave the token while its vellum was painted, and no picture of its own', async () => {
    const { api, app, files, collection, token } = await atlas();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() });
    await app.vault.createBinary('Art/own.png', png(4, 4, 9));
    const art = { picture: 'Art/own.png', scale: 1, x: 0, y: 0 };
    work.vellum.mockImplementationOnce(async () => {
      await AssetService.getInstance(app).updateAsset(id, { look: { ...token('Imp').look, art } });
      return { image: new Blob(['outdated']), thumbnail: null, preview: null, sourcePreview: null, clear: 0.3 };
    });
    await api.libraryTokens.update(id, { image: png(), whole: whole(WIDE, { x: 0.25, y: 0, side: 0.5 }) });
    const { look } = token('Imp');
    expect(look).toEqual({ depth: true, art, background: expect.objectContaining({ vellum: true, auto: true }) });
    expect(lookFiles(files)).toEqual([(look!.background as { picture: string }).picture]);
  });
});

describe('a call with whole art that fails', () => {
  const input = whole(WIDE, { x: 0.25, y: 0, side: 0.5 });

  it.each(['create', 'update'] as const)('leaves no file where the art cannot be converted, or Atlas unloads as it is written (%s)', async (call) => {
    const { api, app, files, collection, unload, token } = await atlas();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() });
    const before = { files: assetFiles(files), look: token('Imp').look };
    const run = (): Promise<unknown> => (call === 'create'
      ? api.libraryTokens.create({ collectionId: collection, name: 'Imp 2', image: png(), whole: input })
      : api.libraryTokens.update(id, { image: png(), whole: input }));

    work.fit.mockRejectedValueOnce(new Error('no worker'));
    await expect(run()).rejects.toThrow('no worker');
    expect(assetFiles(files)).toEqual(before.files);

    interceptWrites(app.vault, 'createBinary', (path) => { if (path.includes('/look-')) unload(); });
    await expect(run()).rejects.toThrow('unloaded');
    expect(assetFiles(files)).toEqual(before.files);
    expect(token('Imp').look).toEqual(before.look);
  });

  it('leaves no file where the collection goes while the art is converted', async () => {
    const { api, app, files, collection } = await atlas();
    work.fit.mockImplementationOnce(async (file: Blob) => {
      await AssetService.getInstance(app).deleteCollection(collection);
      return converted(file);
    });
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), whole: input })).rejects.toThrow('no collection');
    expect(assetFiles(files)).toEqual([]);
  });
});

describe('whole art that is refused', () => {
  const frame = { x: 0, y: 0, side: 1 };
  const image = png(400, 200);
  const cases: readonly { readonly whole: unknown; readonly says: string }[] = [
    { whole: null, says: 'whole is no object' },
    { whole: { frame }, says: 'whole.image is no ArrayBuffer' },
    { whole: { image: new Uint8Array(40).buffer, frame }, says: 'whole.image is no PNG, JPEG, WebP, GIF or BMP' },
    { whole: { image: apng(), frame }, says: 'whole.image is a moving picture' },
    { whole: { image: png(400, 200, 0, 16 * 1024 * 1024 + 1), frame }, says: 'whole.image has 16777217 bytes' },
    { whole: { image }, says: 'whole.frame is no object' },
    { whole: { image, frame: { x: 0, y: NaN, side: 1 } }, says: 'whole.frame has no numbers' },
    { whole: { image, frame: { x: 0, y: 0, side: 0 } }, says: 'whole.frame.side is less than a pixel' },
    { whole: { image, frame: { x: 0, y: 0.5, side: 1 } }, says: 'whole.frame lies beside whole.image' },
  ];

  it.each(cases)('$says', async ({ whole: given, says }) => {
    const { api, files, collection } = await atlas();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() });
    const before = assetFiles(files);
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), whole: given as WholeArt })).rejects.toThrow(`libraryTokens.create: ${says}`);
    await expect(api.libraryTokens.update(id, { image: png(), whole: given as WholeArt })).rejects.toThrow(`libraryTokens.update: ${says}`);
    expect(assetFiles(files)).toEqual(before);
  });

  it('without the picture that shows a square of it, or beside one that moves', async () => {
    const { api, collection } = await atlas();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() });
    await expect(api.libraryTokens.update(id, { whole: whole(WIDE, frame) })).rejects.toThrow('whole needs image');
    await expect(api.libraryTokens.update(id, { image: apng(), whole: whole(WIDE, frame) })).rejects.toThrow('image moves');
  });
});
