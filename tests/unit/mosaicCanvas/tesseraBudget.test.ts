// @vitest-environment jsdom
import { Ticker, type TextureSource } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { TesseraBudget, type TesseraBudgetRank } from '../../../src/app/pixi/mosaicCanvas/tesseraBudget';
import { TesseraTextureCache } from '../../../src/app/pixi/mosaicCanvas/tesseraTextureCache';
import { UploadPacer } from '../../../src/app/pixi/mosaicCanvas/uploadPacer';
import { viewTesseraBudget } from '../../../src/app/pixi/mosaicCanvas/viewTesseraBudget';
import { DESKTOP_BUDGETS } from '../../../src/app/platform/deviceBudgets';

class Bitmap {
  readonly close = vi.fn();
  readonly width = 512;
  readonly height = 512;
}

const bitmap = (): ImageBitmap => new Bitmap() as unknown as ImageBitmap;
const frame = { x: 1, y: 1, width: 510, height: 510 };
const TESSERA_BYTES = 512 * 512 * 4;
/** Each upload takes this long on the view's clock: one fits the pacer's 2 ms a frame, two do not. */
const UPLOAD_MS = 1.5;

/** One view: a budget of `tesserae` tesserae its maps share, and a cache per map. */
function view(tesserae: number): {
  budget: TesseraBudget;
  ticker: Ticker;
  map: (rank: TesseraBudgetRank, name: string) => TesseraTextureCache;
  tick: () => void;
  uploaded: string[];
} {
  const ticker = new Ticker();
  let clock = 0;
  let time = 0;
  const uploaded: string[] = [];
  const budget = new TesseraBudget({ ticker, budgetBytes: tesserae * TESSERA_BYTES, pacer: new UploadPacer(2, () => clock) });
  const map = (rank: TesseraBudgetRank, name: string): TesseraTextureCache => new TesseraTextureCache({
    ticker,
    renderer: { texture: { initSource: (source: TextureSource): void => { uploaded.push(`${name}:${source.label}`); clock += UPLOAD_MS; } } },
    requestRender: () => undefined,
    budget: { shared: budget, rank },
  });
  return { budget, ticker, map, tick: () => ticker.update((time += 16)), uploaded };
}

/** Adds `keys` to `cache`, each texture's source labelled with its key. */
function fill(cache: TesseraTextureCache, keys: string[]): void {
  for (const key of keys) cache.add(key, bitmap(), frame).source.label = key;
}

describe('TesseraBudget', () => {
  it('holds the textures of all maps of a view within one budget', () => {
    const { budget, map } = view(4);
    const main = map('main', 'map');
    const roof = map('aside', 'roof');
    const ghost = map('aside', 'ghost');
    fill(main, ['m/0/0/0', 'm/0/1/0']);
    fill(roof, ['r/0/0/0', 'r/0/1/0']);
    fill(ghost, ['g/0/0/0', 'g/0/1/0']);
    expect(budget.bytes).toBe(4 * TESSERA_BYTES);
    expect(main.size + roof.size + ghost.size).toBe(4);
  });

  it('evicts the other maps\' least recently used textures before the main map\'s, however old those are', () => {
    const { map } = view(3);
    const main = map('main', 'map');
    const roof = map('aside', 'roof');
    fill(main, ['m/0/0/0', 'm/0/1/0']);
    fill(roof, ['r/0/0/0', 'r/0/1/0']);
    expect(main.has('m/0/0/0') && main.has('m/0/1/0')).toBe(true);
    expect(roof.has('r/0/0/0')).toBe(false);
    expect(roof.has('r/0/1/0')).toBe(true);
  });

  it('evicts the main map\'s least recently used textures once the other maps hold none it may take', () => {
    const { map } = view(3);
    const main = map('main', 'map');
    const roof = map('aside', 'roof');
    fill(roof, ['r/0/0/0']);
    roof.pin({}, ['r/0/0/0']);
    fill(main, ['m/0/0/0', 'm/0/1/0']);
    main.get('m/0/0/0');
    fill(main, ['m/0/2/0']);
    expect(roof.has('r/0/0/0')).toBe(true);
    expect(main.has('m/0/1/0')).toBe(false);
    expect(main.has('m/0/0/0') && main.has('m/0/2/0')).toBe(true);
  });

  it('never evicts a pinned texture of any map, nor the one just added', () => {
    const { budget, map } = view(1);
    const main = map('main', 'map');
    const roof = map('aside', 'roof');
    fill(roof, ['r/0/0/0']);
    roof.pin({}, ['r/0/0/0']);
    fill(main, ['m/0/0/0']);
    expect(roof.has('r/0/0/0') && main.has('m/0/0/0')).toBe(true);
    expect(budget.bytes).toBe(2 * TESSERA_BYTES);
  });

  it('uploads the main map\'s textures first within the frame\'s time, then the other maps\'', () => {
    const { map, tick, uploaded } = view(10);
    const roof = map('aside', 'roof');
    const main = map('main', 'map');
    fill(roof, ['r/0/0/0', 'r/0/1/0']);
    fill(main, ['m/0/0/0', 'm/0/1/0']);
    tick();
    expect(uploaded).toEqual(['map:m/0/0/0']);
    tick();
    tick();
    tick();
    expect(uploaded).toEqual(['map:m/0/0/0', 'map:m/0/1/0', 'roof:r/0/0/0', 'roof:r/0/1/0']);
  });

  it('runs on the ticker while a map is in it and leaves the ticker with the last one', () => {
    const { map, ticker } = view(4);
    const listeners = ticker.count;
    const main = map('main', 'map');
    const roof = map('aside', 'roof');
    expect(ticker.count).toBe(listeners + 1);
    main.destroy();
    expect(ticker.count).toBe(listeners + 1);
    roof.destroy();
    expect(ticker.count).toBe(listeners);
  });

  it('is one budget for every map a renderer draws, of the device\'s tile texture memory', () => {
    const renderer = {};
    const first = viewTesseraBudget(renderer, 'main');
    const second = viewTesseraBudget(renderer, 'aside');
    expect(second.shared).toBe(first.shared);
    expect([first.rank, second.rank]).toEqual(['main', 'aside']);
    expect(viewTesseraBudget({}, 'main').shared).not.toBe(first.shared);
    const cache = new TesseraTextureCache({ ticker: new Ticker(), renderer: null, requestRender: () => undefined, budget: first });
    const count = Math.floor(DESKTOP_BUDGETS.tileTextureBudget / TESSERA_BYTES) + 1;
    fill(cache, Array.from({ length: count }, (_, i) => `k/0/${i}/0`));
    expect(cache.size).toBe(count - 1);
    cache.destroy();
  });
});
