// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { remakeOpeningVellums } from '../../../src/app/ringPanel/vellum/openingVellums';
import { vellumFrame } from '../../../src/app/ringPanel/vellum/vellumFrame';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// The image workers paint each vellum one after another; the test sees where each was told the art lies.
const vellum = vi.hoisted(() => ({ render: vi.fn(), running: 0, most: 0 }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

const RING = 'ring_shield';
const OLD = (name: string): string => `atlas-vtt/assets/look-${name}_vellum_1798063169469_e0gair.webp`;
const libraries: RingLibrary[] = [];

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  vellum.running = 0;
  vellum.most = 0;
  vellum.render.mockReset();
  vellum.render.mockImplementation(async () => {
    vellum.most = Math.max(vellum.most, ++vellum.running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    vellum.running--;
    return { image: new Blob([new Uint8Array([9, 9])]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.3 };
  });
});
afterEach(() => { for (const library of libraries.splice(0)) library.destroy(); });

async function setup() {
  const ring = { format: 1, id: RING, name: 'Shield', tags: [], picture: `${RING}.webp`, opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour' };
  const { app, files } = createInMemoryApp({ files: { [`atlas-vtt/rings/${RING}.json`]: JSON.stringify(ring), [`atlas-vtt/rings/${RING}.webp`]: 'r' } });
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, new Uint8Array(data).join(',')); return new TFile(path); });
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  const assets = AssetService.getInstance(app);
  const token = async (name: string, look: TokenAsset['look']): Promise<TokenAsset> => {
    files.set(`atlas-vtt/assets/${name}.png`, 'art');
    if (look?.background && 'picture' in look.background) files.set(look.background.picture, 'old vellum');
    return assets.addTokenAsset({ name, imagePath: `atlas-vtt/assets/${name}.png`, tags: [], collection: 'Default', showRing: true, ...(look && { look }) });
  };
  return { app, files, library, assets, token };
}

const backgroundOf = async (assets: AssetService, id: string) => ((await assets.getAssetById(id)) as TokenAsset).look?.background;

it('makes the vellums of the library tokens wearing an own ring anew for its new opening, one at a time, behind other work', async () => {
  const { app, files, library, assets, token } = await setup();
  const imp = await token('Imp', { ring: RING, background: { picture: OLD('Imp'), vellum: true, auto: true } });
  const wisp = await token('Wisp', { ring: RING, background: { picture: OLD('Wisp'), vellum: '#c4a064' } });
  const other = await token('Orc', { ring: 'atlas:iron', background: { picture: OLD('Orc'), vellum: true } });
  const bare = await token('Ghost', { ring: RING, background: null });
  library.update(RING, { opening: { x: 0, y: -0.2, radius: 0.5 } });

  expect(await remakeOpeningVellums(app, RING)).toBe(2);
  expect(vellum.most).toBe(1);
  // Laid out for the opening as it is now.
  const shown = resolveShownLook(imp, null, 'atlas:iron', (id) => library.get(id)?.shown ?? null);
  expect(shown.ring?.opening).toEqual({ x: 0, y: -0.2, radius: 0.5 });
  expect(vellum.render.mock.calls[0]![1]).toMatchObject(vellumFrame(shown, { width: 1, height: 1 })!);
  expect(vellum.render.mock.calls.map((call) => (call[3] as { background: boolean }).background)).toEqual([true, true]);
  const made = await backgroundOf(assets, imp.id) as { picture: string; vellum: true; auto: true };
  expect(made).toMatchObject({ vellum: true, auto: true });
  expect(made.picture).not.toBe(OLD('Imp'));
  expect(files.has(made.picture)).toBe(true);
  expect(await backgroundOf(assets, wisp.id)).toMatchObject({ vellum: '#c4a064' });
  // The pictures for the old opening go once nothing shows them; tokens of other rings and None stay as they were.
  expect(files.has(OLD('Imp'))).toBe(false);
  expect(files.has(OLD('Wisp'))).toBe(false);
  expect(await backgroundOf(assets, other.id)).toEqual({ picture: OLD('Orc'), vellum: true });
  expect(await backgroundOf(assets, bare.id)).toBeNull();
});

it('leaves a token whose look changed meanwhile as it is now, and keeps nothing it made for it', async () => {
  const { app, files, assets, token } = await setup();
  const imp = await token('Imp', { ring: RING, background: { picture: OLD('Imp'), vellum: true, auto: true } });
  vellum.render.mockImplementationOnce(async () => {
    await assets.updateAsset(imp.id, { look: { ring: RING, background: null } });
    return { image: new Blob([new Uint8Array([9, 9])]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.3 };
  });
  const before = new Set(files.keys());
  expect(await remakeOpeningVellums(app, RING)).toBe(0);
  expect(await backgroundOf(assets, imp.id)).toBeNull();
  expect([...files.keys()].filter((path) => !before.has(path) && path.includes('_vellum_'))).toEqual([]);
});

it('leaves vellum alone that a ring with a background of its own hides, and makes one chosen by hand anew', async () => {
  const { app, library, assets, token } = await setup();
  await library.replace(RING, { }, { background: { name: 'background.webp', data: new Uint8Array([1]).buffer } });
  const hidden = await token('Imp', { ring: RING, background: { picture: OLD('Imp'), vellum: true, auto: true } });
  const chosen = await token('Wisp', { ring: RING, background: { picture: OLD('Wisp'), vellum: '#c4a064' } });
  library.update(RING, { opening: { x: 0, y: -0.2, radius: 0.5 } });
  expect(await remakeOpeningVellums(app, RING)).toBe(1);
  expect(await backgroundOf(assets, hidden.id)).toEqual({ picture: OLD('Imp'), vellum: true, auto: true });
  expect(await backgroundOf(assets, chosen.id)).not.toEqual({ picture: OLD('Wisp'), vellum: '#c4a064' });
});
