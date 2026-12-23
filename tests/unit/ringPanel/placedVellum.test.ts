// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { changePlacedLooks } from '../../../src/app/ringPanel/vellum/placedVellum';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { madeForLook } from '../../../src/app/services/assetImageFiles';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { getHistoryStore } from '../../../src/app/stores/history';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const vellum = vi.hoisted(() => ({ clear: 0.3, render: vi.fn() }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

const ART = 'atlas-vtt/assets/orc.png';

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
  vellum.clear = 0.3;
  vellum.render.mockReset();
  vellum.render.mockImplementation(async () => ({ image: new Blob([new Uint8Array([9])]), thumbnail: null, preview: null, sourcePreview: null, clear: vellum.clear }));
});

/** `count` copies of the orc on a map. */
function orcs(count: number, own: Partial<Token> = {}): ViewAtlasStore {
  const store = createViewAtlasStore(app, `placed-vellum-${Math.random()}`);
  const tokens = Object.fromEntries(Array.from({ length: count }, (_, index) => [`p${index}`, { id: `p${index}`, kind: 'token', imagePath: ART, assetId: library.id, x: index * 70, y: 0, ...own } as Token]));
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens } });
  getHistoryStore(store)?.getState().clear();
  return store;
}

const settle = async (store: ViewAtlasStore, ids: readonly string[]): Promise<Token[]> => {
  await vi.waitFor(() => expect((store.getState().objects.tokens.p0 as Token).look?.background).toBeDefined());
  return ids.map((id) => store.getState().objects.tokens[id] as Token);
};

describe('vellum chosen for tokens on a map', () => {
  it('gives copies of one token one picture, written once, in one undo step', async () => {
    const store = orcs(3);
    changePlacedLooks(app, store, ['p0', 'p1', 'p2'], { vellum: '#8fa07e' });
    const placed = await settle(store, ['p0', 'p1', 'p2']);
    const pictures = placed.map((token) => (token.look?.background as { picture: string }).picture);
    expect(new Set(pictures).size).toBe(1);
    expect(madeForLook(pictures[0]!)).toBe(true);
    expect(placed[0]!.look?.background).toEqual({ picture: pictures[0], vellum: '#8fa07e' });
    expect(vellum.render).toHaveBeenCalledTimes(1);
    const history = getHistoryStore(store)!.getState();
    history.undo();
    expect((store.getState().objects.tokens.p1 as Token).look?.background).toBeUndefined();
  });

  it('leaves the background as it was where the art covers all of the vellum', async () => {
    vellum.clear = 0;
    const store = orcs(1, { look: { background: null } });
    changePlacedLooks(app, store, ['p0'], { vellum: true });
    await vi.waitFor(() => expect(vellum.render).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((store.getState().objects.tokens.p0 as Token).look).toEqual({ background: null });
  });
});

describe('a ring put on a token on a map', () => {
  it('brings vellum by itself where the token had none and chose no background, and writes no file without', async () => {
    const store = orcs(1, { look: { ring: null }, showRing: false });
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    const [token] = await settle(store, ['p0']);
    expect(token!.look?.background).toMatchObject({ vellum: true, auto: true });
    expect(token!.look?.ring).toBe('atlas:iron');
  });

  it('keeps None, and changes another ring at once without a picture', () => {
    const store = orcs(1, { look: { ring: null, background: null }, showRing: false });
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:iron' });
    expect((store.getState().objects.tokens.p0 as Token).look).toEqual({ ring: 'atlas:iron', background: null });
    changePlacedLooks(app, store, ['p0'], { ring: 'atlas:oak' });
    expect(vellum.render).not.toHaveBeenCalled();
  });
});
