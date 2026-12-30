import { describe, expect, it, vi, type Mock } from 'vitest';
import { containsPoint, type Rect } from '../../../src/geometry/rect';
import type { ImageDraw, RenderedImage } from '../../../src/source/pdfTypes';
import type { CutClient } from '../../../src/cutOut/work/CutClient';
import { PointHost } from '../../../src/cutOut/work/PointHost';
import type { SeenBefore } from '../../../src/cutOut/work/pointProtocol';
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

const asking = (host: CutHost, points?: PointHost): Pick<CutClient, 'ask' | 'point'> => ({
  ask: (request) => host.answer(request),
  point: (request) => (points ? points.answer(request) : Promise.reject(new Error('Not pointed at.'))),
});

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

  /** A page 600 by 800 with a creature on paper, or in a painting, from 200 to 400 across and 300 to 460 down. */
  const CREATURE: Rect = [200, 300, 400, 460];
  function book(source: 'stored' | 'painted', images: readonly ImageDraw[]): { readonly cuts: CutOuts; readonly pageArt: Mock; readonly prepare: Mock; readonly pointed: Mock } {
    const pageArt = vi.fn((_page: number, area: Rect, _framed: Rect, scale: number): Promise<PageArt> => {
      const [width, height] = [Math.round((area[2] - area[0]) * scale), Math.round((area[3] - area[1]) * scale)];
      const draw = (ground: readonly number[]): RenderedImage => {
        const rgba = new Uint8ClampedArray(width * height * 4);
        for (let i = 0; i < width * height; i++) {
          const [x, y] = [area[0] + ((i % width) + 0.5) / scale, area[1] + (Math.floor(i / width) + 0.5) / scale];
          rgba.set(containsPoint(CREATURE, x, y) ? [90, 30, 20, 255] : ground, i * 4);
        }
        return { width, height, rgba };
      };
      const art = source === 'stored' ? draw([0, 0, 0, 0]) : null;
      return Promise.resolve({ source, bare: draw([250, 250, 250, 255]), art, known: { width, height, data: new Uint8Array(width * height).fill(128) }, print: [] });
    });
    const maskOfDark = ({ width, height, rgba }: RenderedImage): Mask => ({ width, height, data: Uint8Array.from({ length: width * height }, (_, i) => (rgba[i * 4]! < 200 ? 255 : 0)) });
    const pointed = vi.fn((image: RenderedImage) => Promise.resolve(maskOfDark(image)));
    const points = new PointHost({ pointed, paper: () => null });
    const prepare = vi.fn((bare: RenderedImage, _framed: Rect, _print: unknown, seen?: SeenBefore) => {
      const found = seen && points.seen(seen, bare);
      return { mask: () => (found ? Promise.resolve(found) : Promise.reject(new Error('Looked for twice.'))), steer: () => Promise.reject(new Error('Not corrected.')) };
    });
    const host = new CutHost({
      prepare, paper: () => null,
      settle: (bare, likely) => ({ ...bare, rgba: bare.rgba.map((value, i) => (i % 4 === 3 ? likely.data[i >> 2]! : value)) }),
      toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
      encode: () => Promise.resolve(new ArrayBuffer(1)),
    });
    return { cuts: new CutOuts({ pageSize: () => ({ width: 600, height: 800 }), pageArt, imageDraws: () => Promise.resolve(images) }, asking(host, points)), pageArt, prepare, pointed };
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
      expect([alpha(300, 380), alpha(210, 310), alpha(190, 380), alpha(300, 470)].map((value) => value > 127)).toEqual([true, true, false, false]);
    }
    expect(pointed).toHaveBeenCalledTimes(1);
  });

  it('forgets the creature where a square is drawn for something else', async () => {
    const { cuts, prepare } = book('painted', []);
    await cuts.frameAt(0, { x: 300, y: 380 });
    await cuts.figure({ ...CROP, rect: [10, 560, 210, 760] }).catch(() => null);
    expect(prepare.mock.calls[0]![3]).toBeUndefined();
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
