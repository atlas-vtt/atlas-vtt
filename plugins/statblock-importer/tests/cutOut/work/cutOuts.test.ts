import { describe, expect, it, vi, type Mock } from 'vitest';
import type { Rect } from '../../../src/geometry/rect';
import type { ImageDraw, RenderedImage } from '../../../src/source/pdfTypes';
import type { CutClient } from '../../../src/cutOut/work/CutClient';
import { PointHost } from '../../../src/cutOut/work/PointHost';
import type { Mask, PageArt } from '../../../src/cutOut/cutOut';
import { CutHost } from '../../../src/cutOut/work/CutHost';
import { CutOuts } from '../../../src/cutOut/work/CutOuts';
import type { Crop } from '../../../src/scanJob/book/bookDraft';

const CROP: Crop = { page: 0, rect: [200, 200, 300, 300], cut: {} };

function artOf(red: number): PageArt {
  const image = { width: 1024, height: 1024, rgba: new Uint8ClampedArray(1024 * 1024 * 4).fill(red) };
  return { source: 'stored', bare: image, art: image, known: { width: 1024, height: 1024, data: new Uint8Array(1024 * 1024) }, print: [] };
}

/** One worker's cutter, which every open book shares. */
function cutter(): CutHost {
  return new CutHost({
    prepare: () => ({ mask: () => Promise.reject(new Error('Not looked for.')), steer: () => Promise.reject(new Error('Not corrected.')) }),
    paper: () => null,
    settle: (bare) => bare,
    toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
    encode: () => Promise.resolve(new ArrayBuffer(1)),
  });
}

const asking = (host: CutHost): Pick<CutClient, 'ask'> => ({ ask: (request) => host.answer(request) });

describe('the figures of a book\'s squares', () => {
  it('are those of the book as it is open now, not of its last opening with other layers on', async () => {
    const host = cutter();
    const opened = (red: number): CutOuts => new CutOuts({ pageSize: () => ({ width: 600, height: 800 }), renderRevision: () => 1, pageArt: () => Promise.resolve(artOf(red)) }, asking(host));
    const reds: (number | undefined)[] = [];
    for (const red of [130, 180]) reds.push((await opened(red).figure(CROP))?.bitmap.rgba?.[0]);
    expect(reds).toEqual([130, 180]);
  });

  it('read their page once, however often one is asked for at the same time', async () => {
    const host = cutter();
    const pageArt = vi.fn(() => Promise.resolve(artOf(130)));
    const cuts = new CutOuts({ pageSize: () => ({ width: 600, height: 800 }), pageArt }, asking(host));
    const [figure, token] = await Promise.all([cuts.figure(CROP), cuts.token(CROP, null, 500)]);
    expect([pageArt.mock.calls.length, figure !== null, token !== null]).toEqual([1, true, true]);
  });

  /** A page 600 by 800 with an oval creature on paper, or in a painting, from 200 to 400 across and 300 to 460 down. */
  const isCreature = (x: number, y: number): boolean => ((x - 300) / 100) ** 2 + ((y - 380) / 80) ** 2 <= 1;
  function book(source: 'stored' | 'painted', images: readonly ImageDraw[]): { readonly cuts: CutOuts; readonly restart: () => void; readonly pageArt: Mock; readonly prepare: Mock; readonly pointed: Mock } {
    const pageArt = vi.fn((_page: number, area: Rect, _framed: Rect, scale: number): Promise<PageArt> => {
      const [width, height] = [Math.round((area[2] - area[0]) * scale), Math.round((area[3] - area[1]) * scale)];
      const draw = (ground: readonly number[]): RenderedImage => {
        const rgba = new Uint8ClampedArray(width * height * 4);
        for (let i = 0; i < width * height; i++) {
          const [x, y] = [area[0] + ((i % width) + 0.5) / scale, area[1] + (Math.floor(i / width) + 0.5) / scale];
          rgba.set(isCreature(x, y) ? [90, 30, 20, 255] : ground, i * 4);
        }
        return { width, height, rgba };
      };
      const art = source === 'stored' ? draw([0, 0, 0, 0]) : null;
      return Promise.resolve({ source, bare: draw([250, 250, 250, 255]), art, known: { width, height, data: new Uint8Array(width * height).fill(128) }, print: [] });
    });
    const maskOfDark = ({ width, height, rgba }: RenderedImage): Mask => ({ width, height, data: Uint8Array.from({ length: width * height }, (_, i) => (rgba[i * 4]! < 200 ? 255 : 0)) });
    /** The creature, and then its left half. */
    const pointed = vi.fn((image: RenderedImage) => Promise.resolve({
      count: 2,
      mask: (index: number): Promise<Mask> => {
        const { width, height, data } = maskOfDark(image);
        const middle = data.reduce((sum, value, i) => sum + (value ? i % width : 0), 0) / Math.max(1, data.filter(Boolean).length);
        return Promise.resolve({ width, height, data: index === 0 ? data : data.map((value, i) => (i % width < middle ? value : 0)) });
      },
    }));
    const prepare = vi.fn((_bare: RenderedImage, _framed: Rect, _print: unknown, found: Mask | null) => (
      { mask: () => Promise.reject(new Error('Looked for twice.')), steer: () => (found ? Promise.resolve(found) : Promise.reject(new Error('Looked for twice.'))) }
    ));
    const worker = (): [CutHost, PointHost] => {
      const host = new CutHost({
        prepare, paper: () => null,
        settle: (bare, likely) => ({ ...bare, rgba: bare.rgba.map((value, i) => (i % 4 === 3 ? likely.data[i >> 2]! : value)) }),
        toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
        encode: () => Promise.resolve(new ArrayBuffer(1)),
      });
      return [host, new PointHost({ pointed, paper: () => null, know: host.know })];
    };
    let [host, points] = worker();
    let life = 1;
    const client: Pick<CutClient, 'ask' | 'point' | 'life'> = { ask: (request) => host.answer(request), point: (request) => points.answer(request), get life() { return life; } };
    const restart = (): void => {
      [host, points] = worker();
      life++;
    };
    return { cuts: new CutOuts({ pageSize: () => ({ width: 600, height: 800 }), pageArt, imageDraws: () => Promise.resolve(images) }, client), restart, pageArt, prepare, pointed };
  }
  const picture = (rect: Rect): ImageDraw => ({ bbox: rect, visible: rect, kind: 'image' });

  it('frames the creature pointed at in a picture the page draws, without looking for it', async () => {
    const { cuts, pageArt, pointed } = book('stored', [picture([180, 280, 420, 480])]);
    const square = await cuts.frameAt(0, { x: 300, y: 380 });
    const [x0, y0, x1, y1] = square!;
    expect([(x0 + x1) / 2, (y0 + y1) / 2].map(Math.round)).toEqual([300, 380]);
    expect(x1 - x0).toBeCloseTo(y1 - y0, 3);
    expect(x1 - x0).toBeGreaterThan(200);
    expect(x1 - x0).toBeLessThan(230);
    expect([pageArt.mock.calls.length, pointed.mock.calls.length]).toEqual([1, 0]);
  });

  it('finds nothing on empty paper', async () => {
    const { cuts, pointed } = book('painted', []);
    expect(await cuts.frameAt(0, { x: 60, y: 60 })).toBeNull();
    expect(pointed).not.toHaveBeenCalled();
  });

  it('cuts from the square, moved a little too, the very creature found, and looks for it once', async () => {
    const { cuts, pointed } = book('painted', []);
    const square = await cuts.frameAt(0, { x: 300, y: 380 });
    const [x0, y0, x1, y1] = square!;
    for (const by of [0, 15]) {
      const figure = await cuts.figure({ ...CROP, rect: [x0 + by, y0, x1 + by, y1] });
      const { width, rgba } = figure!.bitmap;
      const scale = width / (figure!.area[2] - figure!.area[0]);
      const alpha = (x: number, y: number): number => rgba![(Math.round((y - figure!.area[1]) * scale) * width + Math.round((x - figure!.area[0]) * scale)) * 4 + 3]!;
      expect([alpha(300, 380), alpha(215, 380), alpha(190, 380), alpha(300, 470)].map((value) => value > 127)).toEqual([true, true, false, false]);
    }
    expect(pointed).toHaveBeenCalledTimes(1);
  });

  it('forgets the creature where a square is drawn for something else', async () => {
    const { cuts, prepare } = book('painted', []);
    await cuts.frameAt(0, { x: 300, y: 380 });
    await cuts.figure({ ...CROP, rect: [10, 560, 210, 760] }).catch(() => null);
    expect(prepare.mock.calls[0]![3]).toBeNull();
  });

  const alphaOf = async (cuts: CutOuts, crop: Crop): Promise<(x: number, y: number) => number> => {
    const { bitmap: { width, rgba }, area } = (await cuts.figure(crop))!;
    const scale = width / (area[2] - area[0]);
    return (x, y) => rgba![(Math.round((y - area[1]) * scale) * width + Math.round((x - area[0]) * scale)) * 4 + 3]!;
  };

  it('takes another meaning of the place when it is asked again, from the same look, and the first after the last', async () => {
    const { cuts, pointed } = book('painted', []);
    const asked = (turn: number): Promise<Rect | null> => cuts.frameAt(0, { x: 250, y: 380 }, undefined, { turn });
    const [whole, half, again] = [await asked(0), await asked(1), await asked(2)];
    expect([again, pointed.mock.calls.length]).toEqual([whole, 1]);
    const alpha = await alphaOf(cuts, { ...CROP, rect: half! });
    expect([alpha(250, 380), alpha(370, 380)].map((value) => value > 127)).toEqual([true, false]);
  });

  it('cuts each meaning of a place as itself, where the same square fits around both', async () => {
    const { cuts, pointed } = book('painted', []);
    const whole = pointed.getMockImplementation()!;
    // The second is the creature with a gap down its middle, as wide and as high.
    pointed.mockImplementation(async (image: RenderedImage) => {
      const creature = await (await whole(image)).mask(0);
      const inside = [...creature.data.keys()].filter((at) => creature.data[at]).map((at) => at % creature.width);
      const [left, right] = [inside.reduce((a, b) => Math.min(a, b)), inside.reduce((a, b) => Math.max(a, b))];
      const gap = (x: number): boolean => Math.abs(x - (left + right) / 2) < (right - left) / 12;
      return { count: 2, mask: async (index: number) => (index === 0 ? creature : { ...creature, data: creature.data.map((value, at) => (gap(at % creature.width) ? 0 : value)) }) };
    });
    const at = { x: 250, y: 380 };
    const squares = [await cuts.frameAt(0, at), await cuts.frameAt(0, at, undefined, { turn: 1 })];
    const first = await alphaOf(cuts, { ...CROP, rect: squares[0]!, cut: { at } });
    const second = await alphaOf(cuts, { ...CROP, rect: squares[1]!, cut: { at: { ...at, turn: 1 } } });
    expect([squares[1], first(300, 380) > 127, second(300, 380) > 127, second(250, 380) > 127]).toEqual([squares[0], true, false, true]);
  });

  it('finds one of a group in a picture the book stores, after the group itself', async () => {
    const { cuts, pointed } = book('stored', [picture([180, 280, 420, 480])]);
    const group = await cuts.frameAt(0, { x: 250, y: 380 });
    expect(pointed).not.toHaveBeenCalled();
    const one = await cuts.frameAt(0, { x: 250, y: 380 }, undefined, { turn: 2 });
    expect(one![2] - one![0]).toBeLessThan((group![2] - group![0]) * 0.9);
    const alpha = await alphaOf(cuts, { ...CROP, rect: one! });
    expect([alpha(250, 380), alpha(370, 380)].map((value) => value > 127)).toEqual([true, false]);
  });

  it('finds the creature pointed at again once the worker is another, also in a square moved a little, and then asks no more', async () => {
    const { cuts, restart, pointed } = book('painted', []);
    const at = { x: 250, y: 380 };
    const [x0, y0, x1, y1] = (await cuts.frameAt(0, at, undefined, { turn: 1 }))!;
    restart();
    for (const by of [0, 10]) {
      const alpha = await alphaOf(cuts, { page: 0, rect: [x0 + by, y0, x1 + by, y1], cut: { at: { ...at, turn: 1 } } });
      expect([alpha(250, 380), alpha(370, 380)].map((value) => value > 127)).toEqual([true, false]);
    }
    expect(pointed).toHaveBeenCalledTimes(2);
  });

  it('forgets the place pointed at where the square was moved to something else', async () => {
    const { cuts, prepare } = book('painted', []);
    await cuts.figure({ page: 0, rect: [10, 560, 210, 760], cut: { at: { x: 300, y: 380 } } }).catch(() => null);
    expect(prepare.mock.calls[0]![3]).toBeNull();
  });

  it('starts the user\'s strokes from the creature found', async () => {
    const { cuts, prepare } = book('painted', []);
    const square = await cuts.frameAt(0, { x: 300, y: 380 });
    const alpha = await alphaOf(cuts, { ...CROP, rect: square!, cut: { marks: [{ keep: true, radius: 4, points: [300, 380] }] } });
    expect(alpha(215, 380)).toBeGreaterThan(127);
    expect(prepare.mock.calls[0]![3]).not.toBeNull();
  });

  it('looks for nothing where only what the page tells is asked for, and takes the figure nearest to the place', async () => {
    const drawn = book('stored', [picture([180, 280, 420, 480])]);
    expect(await drawn.cuts.frameAt(0, { x: 205, y: 310 }, undefined, { told: true })).not.toBeNull();
    const painted = book('painted', [picture([180, 280, 420, 480])]);
    expect(await painted.cuts.frameAt(0, { x: 300, y: 380 }, undefined, { told: true })).toBeNull();
    expect([drawn.pointed.mock.calls.length, painted.pointed.mock.calls.length]).toEqual([0, 0]);
  });

  it('stops asking once the pointer has gone on', async () => {
    const { cuts, pageArt } = book('painted', []);
    const gone = new AbortController();
    const asked = cuts.frameAt(0, { x: 300, y: 380 }, gone.signal);
    gone.abort();
    await expect(asked).rejects.toThrow();
    expect(pageArt.mock.calls.length).toBeLessThan(2);
  });
});
