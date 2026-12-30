import { describe, expect, it, vi } from 'vitest';
import type { PageArt } from '../../../src/cutOut/cutOut';
import { CutHost } from '../../../src/cutOut/work/CutHost';
import { CutOuts } from '../../../src/cutOut/work/CutOuts';
import type { Rect } from '../../../src/geometry/rect';
import type { Crop } from '../../../src/scanJob/book/bookDraft';
import type { RenderedImage } from '../../../src/source/pdfTypes';

const CROP: Crop = { page: 0, rect: [200, 200, 300, 300], cut: {} };
const PAGE = { width: 600, height: 800 };
/** The figure on the page, in points. */
const FIGURE: Rect = [220, 210, 270, 290];

/** A page of one colour a size, so a picture tells at which size its art was drawn; the page gives the figure, or says nothing of it. */
function pageOf(given: boolean): (page: number, area: Rect, framed: Rect, scale: number, onlyArt?: boolean) => Promise<PageArt> {
  return (_page, area, _framed, scale) => {
    const [width, height] = [Math.round((area[2] - area[0]) * scale), Math.round((area[3] - area[1]) * scale)];
    const picture = (inside: (x: number, y: number) => boolean): RenderedImage => {
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set([Math.min(255, Math.round(scale * 10)), 0, 0, inside(area[0] + (x + 0.5) / scale, area[1] + (y + 0.5) / scale) ? 255 : 0], (y * width + x) * 4);
      return { width, height, rgba };
    };
    const known = { width, height, data: new Uint8Array(width * height).fill(128) };
    return Promise.resolve({ source: given ? 'stored' : 'painted', bare: picture(() => true), art: given ? picture((x, y) => x >= FIGURE[0] && x < FIGURE[2] && y >= FIGURE[1] && y < FIGURE[3]) : null, known, print: [] });
  };
}

function rig(given: boolean): { readonly cuts: CutOuts; readonly pictures: { readonly image: RenderedImage; readonly square: Rect }[]; readonly looked: ReturnType<typeof vi.fn>; readonly pageArt: ReturnType<typeof vi.fn<ReturnType<typeof pageOf>>> } {
  const pictures: { image: RenderedImage; square: Rect }[] = [];
  const looked = vi.fn();
  const host = new CutHost({
    prepare: ({ width, height }, framed) => {
      const scale = (framed[2] - framed[0]) / 100;
      const mask = { width, height, data: Uint8Array.from({ length: width * height }, (_, at) => {
        const [x, y] = [200 + ((at % width) - framed[0]) / scale, 200 + (Math.floor(at / width) - framed[1]) / scale];
        return x >= FIGURE[0] && x < FIGURE[2] && y >= FIGURE[1] && y < FIGURE[3] ? 255 : 0;
      }) };
      return { mask: () => { looked(); return Promise.resolve(mask); }, steer: () => { looked(); return Promise.resolve(mask); } };
    },
    paper: () => null,
    settle: (bare, likely) => ({ ...bare, rgba: bare.rgba.map((value, at) => (at % 4 === 3 ? likely.data[at >> 2]! : value)) }),
    toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
    encode: (image, square) => {
      pictures.push({ image, square });
      return Promise.resolve(new ArrayBuffer(1));
    },
  });
  const pageArt = vi.fn(pageOf(given));
  return { cuts: new CutOuts({ pageSize: () => PAGE, pageArt }, { ask: (request) => host.answer(request) }), pictures, looked, pageArt };
}

describe('a figure handed to Atlas', () => {
  it.each([['the page gives it', true], ['it was looked for', false]] as const)('is cut from finer art where %s, the one that was shown', async (_name, given) => {
    const { cuts, pictures, looked, pageArt } = rig(given);
    await cuts.figure(CROP);
    const made = await cuts.fineToken(CROP, null, 500);
    const [shown, fine] = pageArt.mock.calls.map(([, , , scale]) => scale);
    expect(fine! / shown!).toBeGreaterThan(1.8);
    expect(looked).toHaveBeenCalledTimes(given ? 0 : 1);
    const whole = pictures.at(-1)!;
    expect([whole.square[2] - whole.square[0], whole.square[3] - whole.square[1]].map((side) => Math.round(side / fine!))).toEqual([50, 80]);
    expect(whole.image.rgba[((whole.square[1] + 5) * whole.image.width + whole.square[0] + 5) * 4]).toBe(Math.min(255, Math.round(fine! * 10)));
    // The square lies over the whole as it does on the page: from 200, 200 where the figure starts at 220, 210 and is 50 wide.
    const { x, y, side } = made!.whole.frame;
    for (const [value, on] of [[x, -0.4], [y, -0.2], [side, 2]] as const) expect(value).toBeCloseTo(on, 1);
  });

  it('is cut at the size it was shown where a finer page cannot be drawn the same', async () => {
    const { cuts, pageArt } = rig(false);
    pageArt.mockImplementationOnce(pageOf(false)).mockImplementationOnce(pageOf(true));
    expect(await cuts.fineToken(CROP, null, 500)).not.toBeNull();
  });

  it('reuses found size after eviction from held and requests onlyArt for uncorrected fine renders', async () => {
    const { cuts, pageArt } = rig(true);
    await cuts.figure(CROP);
    // Evict CROP from the 4-entry `held` cache while keeping it in `found`.
    for (let i = 1; i <= 5; i++) await cuts.figure({ page: 0, rect: [200 + i, 200, 300 + i, 300], cut: {} });
    const callsBefore = pageArt.mock.calls.length;
    expect(await cuts.fineToken(CROP, null, 500)).not.toBeNull();
    // Only the single finer `pageArt` call runs (no redundant 1024 px re-find), with `onlyArt: true`.
    expect(pageArt.mock.calls.length - callsBefore).toBe(1);
    expect(pageArt.mock.calls.at(-1)?.[4]).toBe(true);
  });
});
