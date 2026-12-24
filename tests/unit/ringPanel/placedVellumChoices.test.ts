// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { changePlacedLooks } from '../../../src/app/ringPanel/vellum/placedVellum';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { getHistoryStore } from '../../../src/app/stores/history';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Each vellum is painted in the image workers, which a test has not: it waits until the test lets it finish.
const vellum = vi.hoisted(() => ({ render: vi.fn(), paints: [] as Array<(clear?: number) => void> }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

const ART = 'atlas-vtt/assets/orc.png';
const PLUM = '#8c7a9e';
const SAGE = '#93a07c';

let app: ReturnType<typeof createInMemoryApp>['app'];
let files: Map<string, string>;
let library: TokenAsset;

beforeEach(async () => {
  ({ app, files } = createInMemoryApp({ files: { [ART]: 'ORC' } }) as unknown as { app: typeof app; files: Map<string, string> });
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, new Uint8Array(data).join(',')); return new TFile(path); });
  AssetService.resetInstance();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('fen');
  library = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], look: { ring: 'atlas:oak' } }) as TokenAsset;
  vellum.paints.length = 0;
  vellum.render.mockReset();
  vellum.render.mockImplementation((_art: Blob, options: { vellum: { hue?: number } }) => new Promise((resolve) => {
    vellum.paints.push((clear = 0.3) => resolve({ image: new Blob([new Uint8Array([7, Math.round((options.vellum.hue ?? 0) * 100)])]), thumbnail: null, preview: null, sourcePreview: null, clear }));
  }));
});

function orcs(count: number, own: Partial<Token> = {}): ViewAtlasStore {
  const store = createViewAtlasStore(app, `placed-vellum-choices-${Math.random()}`);
  const tokens = Object.fromEntries(Array.from({ length: count }, (_, index) => [`p${index}`, { id: `p${index}`, kind: 'token', imagePath: ART, assetId: library.id, x: index * 70, y: 0, ...own } as Token]));
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens } });
  getHistoryStore(store)?.getState().clear();
  return store;
}

const tokenOf = (store: ViewAtlasStore, id = 'p0'): Token => store.getState().objects.tokens[id] as Token;
const idle = async (): Promise<void> => { for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)); };
/** Lets the `index`th vellum painted finish, and everything that follows it. */
async function finish(index: number, clear?: number): Promise<void> {
  await vi.waitFor(() => expect(vellum.paints[index]).toBeDefined());
  vellum.paints[index]!(clear);
  await idle();
}
const vellumFiles = (): string[] => [...files.keys()].filter((path) => path.includes('vellum'));
const pictureOf = (token: Token): string | undefined => (token.look?.background as { picture?: string } | null | undefined)?.picture;
const ringless = { look: { ring: null }, showRing: false } as const;

describe('quick changes of mind on a map, the newest winning', () => {
  it('None after a vellum: None shows at once and stays, and the vellum leaves no file', async () => {
    const store = orcs(1);
    changePlacedLooks(app, store, ['p0'], { vellum: PLUM });
    changePlacedLooks(app, store, ['p0'], { background: null });
    expect(tokenOf(store).look?.background).toBeNull();
    await finish(0);
    expect(tokenOf(store).look?.background).toBeNull();
    expect(vellumFiles()).toEqual([]);
  });

  it('a vellum after None: the vellum', async () => {
    const store = orcs(1);
    changePlacedLooks(app, store, ['p0'], { background: null });
    changePlacedLooks(app, store, ['p0'], { vellum: PLUM });
    await finish(0);
    expect(tokenOf(store).look?.background).toMatchObject({ vellum: PLUM });
  });

  it.each([[0, 1], [1, 0]])('one vellum after another, painted in the order %i, %i: the second, in one file', async (first, second) => {
    const store = orcs(1);
    changePlacedLooks(app, store, ['p0'], { vellum: PLUM });
    changePlacedLooks(app, store, ['p0'], { vellum: SAGE });
    await vi.waitFor(() => expect(vellum.paints).toHaveLength(2));
    await finish(first);
    await finish(second);
    expect(tokenOf(store).look?.background).toMatchObject({ vellum: SAGE });
    expect(vellumFiles()).toEqual([pictureOf(tokenOf(store))]);
  });

  it.each([
    ['a new colour', { colour: '#e93147' }, { ringColor: '#e93147' }],
    ['Over the ring', { over: true }, { look: { over: { at: 0, width: 180 } } }],
  ] as const)('%s after a ring put on: the ring with its vellum and the change, in one undo step', async (_name, change, kept) => {
    const store = orcs(1, ringless);
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    changePlacedLooks(app, store, ['p0'], change);
    await finish(0);
    expect(tokenOf(store)).toMatchObject({ ...kept, look: { ring: 'atlas:iron', background: { vellum: true, auto: true } } });
    expect(vellum.render).toHaveBeenCalledTimes(1);
    getHistoryStore(store)!.getState().undo();
    expect(tokenOf(store).look).toEqual({ ring: null });
    expect(tokenOf(store).ringColor).toBeUndefined();
  });

  it('None after a ring put on: the ring and None, no vellum and no file', async () => {
    const store = orcs(1, ringless);
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    changePlacedLooks(app, store, ['p0'], { background: null });
    expect(tokenOf(store).look).toEqual({ ring: 'atlas:iron', background: null });
    await finish(0);
    expect(tokenOf(store).look).toEqual({ ring: 'atlas:iron', background: null });
    expect(vellumFiles()).toEqual([]);
  });

  it('No ring after a ring put on: no ring, no vellum and no file', async () => {
    const store = orcs(1, ringless);
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    changePlacedLooks(app, store, ['p0'], { ring: null });
    await finish(0);
    expect(tokenOf(store).look).toEqual({ ring: null });
    expect(vellumFiles()).toEqual([]);
  });

  it('another built-in ring after a ring put on: the second ring with the vellum the first brought', async () => {
    const store = orcs(1, ringless);
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:wood' });
    await finish(0);
    expect(tokenOf(store).look).toMatchObject({ ring: 'atlas:wood', background: { vellum: true, auto: true } });
    expect(vellum.render).toHaveBeenCalledTimes(1);
  });

  it('a vellum after a ring put on: the ring with the vellum chosen', async () => {
    const store = orcs(1, ringless);
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    changePlacedLooks(app, store, ['p0'], { vellum: SAGE });
    await vi.waitFor(() => expect(vellum.paints).toHaveLength(2));
    await finish(1);
    await finish(0);
    expect(tokenOf(store).look).toMatchObject({ ring: 'atlas:iron', background: { vellum: SAGE } });
    expect(vellumFiles()).toEqual([pictureOf(tokenOf(store))]);
  });

  it('an undo meanwhile: the ring and its vellum go over the token as the undo left it, and are one undo step', async () => {
    const store = orcs(1, ringless);
    changePlacedLooks(app, store, ['p0'], { over: true });
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    getHistoryStore(store)!.getState().undo();
    expect(tokenOf(store).look).toEqual({ ring: null });
    await finish(0);
    expect(tokenOf(store).look).toEqual({ ring: 'atlas:iron', background: expect.objectContaining({ vellum: true, auto: true }) });
    getHistoryStore(store)!.getState().undo();
    expect(tokenOf(store).look).toEqual({ ring: null });
  });

  it('a token deleted meanwhile: nothing written, no file', async () => {
    const store = orcs(1, ringless);
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    store.getState().removeObjects(['p0']);
    await finish(0);
    expect(store.getState().objects.tokens.p0).toBeUndefined();
    expect(vellumFiles()).toEqual([]);
  });

  it('a change of another token meanwhile is its own undo step, written at once', async () => {
    const store = orcs(2, ringless);
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    changePlacedLooks(app, store, ['p1'], { colour: '#e93147' });
    expect(tokenOf(store, 'p1').ringColor).toBe('#e93147');
    await finish(0);
    getHistoryStore(store)!.getState().undo();
    expect(tokenOf(store).look).toEqual({ ring: null });
    expect(tokenOf(store, 'p1').ringColor).toBe('#e93147');
  });
});
