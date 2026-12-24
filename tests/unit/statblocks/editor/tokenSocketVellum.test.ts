// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/app/plugin/atlasLeaves', () => ({ getLoadedAtlasView: () => null }));
// Each vellum is painted in the image workers, which a test has not: it waits until the test lets it finish.
const vellum = vi.hoisted(() => ({ render: vi.fn(), paints: [] as Array<(clear?: number) => void> }));
vi.mock('../../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

import { AssetService, type TokenAsset } from '../../../../src/app/services/AssetService';
import { setLook } from '../../../../src/app/statblocks/editor/token-socket/tokenSocketActions';
import type { PaneEditController } from '../../../../src/app/statblocks/editor/statblock-pane/paneEditContext';
import type { PanelChange } from '../../../../src/app/ringPanel/ringPanelModel';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';

const ART = 'atlas-vtt/assets/orc.webp';
const PLUM = '#8c7a9e';
const SAGE = '#93a07c';

let files: Map<string, unknown>;
let assets: AssetService;
let pane: PaneEditController;
let orc: TokenAsset;

beforeEach(async () => {
  AssetService.resetInstance();
  const made = createInMemoryApp({ files: { [ART]: 'ORC' } });
  files = made.files;
  assets = AssetService.getInstance(made.app);
  await assets.initialize();
  await assets.createCollection('Fen');
  pane = { app: made.app, announce: () => undefined } as unknown as PaneEditController;
  orc = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'Fen', tags: [], look: { ring: null }, showRing: false }) as TokenAsset;
  vellum.paints.length = 0;
  vellum.render.mockReset();
  vellum.render.mockImplementation(() => new Promise((resolve) => {
    vellum.paints.push((clear = 0.3) => resolve({ image: new Blob([new Uint8Array([7])]), thumbnail: null, preview: null, sourcePreview: null, clear }));
  }));
});

const current = (): TokenAsset => assets.loadedTokenAssets().find(({ id }) => id === orc.id)!;
const vellumFiles = (): string[] => [...files.keys()].filter((path) => path.includes('vellum'));
/** Makes the choices one after another as quickly as a GM clicks, each on the token as the panel shows it then. */
async function choose(...changes: PanelChange[]): Promise<Promise<void>[]> {
  const calls: Promise<void>[] = [];
  for (const change of changes) {
    calls.push(setLook(pane, current(), change));
    // A ring is written at once, before the next click.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return calls;
}
/** Lets the vellums finish in `order`, and waits for every call. */
async function finish(calls: Promise<void>[], order: number[]): Promise<void> {
  await vi.waitFor(() => expect(vellum.paints).toHaveLength(order.length));
  for (const index of order) {
    vellum.paints[index]!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await Promise.all(calls);
}

describe('quick changes of mind in the statblock\'s ring panel, the newest winning', () => {
  it('None after a vellum: None, and the vellum leaves no file', async () => {
    const calls = await choose({ vellum: PLUM }, { background: null });
    await finish(calls, [0]);
    expect(current().look?.background).toBeNull();
    expect(vellumFiles()).toEqual([]);
  });

  it.each([[[0, 1]], [[1, 0]]])('one vellum after another, painted in the order %j: the second, in one file', async (order) => {
    const calls = await choose({ vellum: PLUM }, { vellum: SAGE });
    await finish(calls, order);
    expect(current().look?.background).toMatchObject({ vellum: SAGE });
    expect(vellumFiles()).toEqual([(current().look?.background as { picture: string }).picture]);
  });

  it('a new colour after a ring put on: the ring, its vellum and the colour', async () => {
    const calls = await choose({ ring: 'atlas:iron' }, { colour: '#e93147' });
    await finish(calls, [0]);
    expect(current().look).toMatchObject({ ring: 'atlas:iron', colour: '#e93147', background: { vellum: true, auto: true } });
  });

  it('None after a ring put on: the ring and None, no file', async () => {
    const calls = await choose({ ring: 'atlas:iron' }, { background: null });
    await finish(calls, [0]);
    expect(current().look).toEqual({ ring: 'atlas:iron', background: null });
    expect(vellumFiles()).toEqual([]);
  });

  it('No ring after a ring put on: the bare figure, no file', async () => {
    const calls = await choose({ ring: 'atlas:iron' }, { ring: null });
    await finish(calls, [0]);
    expect(current().look).toEqual({ ring: null });
    expect(vellumFiles()).toEqual([]);
  });
});
