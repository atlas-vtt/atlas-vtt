import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageBitmap } from '../../src/worker/protocol';
import { captureScale, captureSlices, stitchBitmaps, type CaptureSpec } from '../../src/ui/show/captureImage';
import { singlePageSpace, splitSpreadRect, spreadPictures, spreadSlotSpace, twoPageSpace } from '../../src/ui/show/spreadCapture';
import { NO_CROP } from '../../src/read/pageCrop';
import { NO_AREA, showReducer, type ShowAction, type ShowState } from '../../src/ui/show/showState';

const PAGE = { width: 600, height: 800 };
const MAP_SPEC: CaptureSpec = { sharpness: 4, longSide: 4096 };

interface DrawCall {
  readonly kind: 'drawImage' | 'putImageData';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

let createdCanvases: { readonly width: number; readonly height: number; readonly draws: DrawCall[] }[] = [];

beforeEach(() => {
  createdCanvases = [];
  vi.stubGlobal('OffscreenCanvas', class {
    readonly draws: DrawCall[] = [];
    width: number;
    height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
      createdCanvases.push({ width, height, draws: this.draws });
    }
    getContext(): unknown {
      return {
        drawImage: (img: { width: number; height: number }, x: number, y: number) => {
          this.draws.push({ kind: 'drawImage', x, y, width: img.width, height: img.height });
        },
        putImageData: (img: { width: number; height: number }, x: number, y: number) => {
          this.draws.push({ kind: 'putImageData', x, y, width: img.width, height: img.height });
        },
      };
    }
    convertToBlob(): Promise<Pick<Blob, 'arrayBuffer'>> {
      const marker = new Uint8Array([0x52, 0x49, 0x46, 0x46, this.width & 0xff, this.height & 0xff]);
      return Promise.resolve({ arrayBuffer: () => Promise.resolve(marker.buffer) });
    }
  });
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('spread coordinate space and splitting', () => {
  it('maps a single page directly without offset', () => {
    const space = singlePageSpace(3, PAGE);
    expect(space.size).toEqual(PAGE);
    expect(splitSpreadRect(space, [50, 100, 450, 600])).toEqual([
      { page: 3, pageSize: PAGE, rect: [50, 100, 450, 600], offsetY: 0 },
    ]);
  });

  it('splits a box spanning a two-page spread cleanly across the spine with zero gap', () => {
    const space = twoPageSpace(1, 2, () => PAGE, PAGE, NO_CROP);
    expect(space.size).toEqual({ width: 1200, height: 800 });

    // Entirely on left page
    expect(splitSpreadRect(space, [100, 50, 500, 700])).toEqual([
      { page: 1, pageSize: PAGE, rect: [100, 50, 500, 700], offsetY: 0 },
    ]);

    // Entirely on right page
    expect(splitSpreadRect(space, [650, 50, 1100, 700])).toEqual([
      { page: 2, pageSize: PAGE, rect: [50, 50, 500, 700], offsetY: 0 },
    ]);

    // Spanning across the spine from x=200 (left) to x=1000 (right)
    expect(splitSpreadRect(space, [200, 100, 1000, 750])).toEqual([
      { page: 1, pageSize: PAGE, rect: [200, 100, 600, 750], offsetY: 0 },
      { page: 2, pageSize: PAGE, rect: [0, 100, 400, 750], offsetY: 0 },
    ]);
  });

  it('accounts for active crop insets and differing page sizes when splitting a spread', () => {
    const left = { width: 600, height: 800 };
    const right = { width: 500, height: 600 };
    const crop = { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 };
    // Visible sizes: left = 480x640, right = 400x480; slot = 480x640
    const slot = { width: 480, height: 640 };
    const space = twoPageSpace(1, 2, (p) => (p === 1 ? left : right), slot, crop);

    // Drag across both pages from x=100..700, y=0..640
    const slices = splitSpreadRect(space, [100, 0, 700, 640]);
    expect(slices).toHaveLength(2);
    // Left page visible x=[0..480], y=[0..640], pdfOffset=(60, 80) -> pdf x=[160..540], y=[80..720]
    expect(slices[0]).toEqual({ page: 1, pageSize: left, rect: [160, 80, 540, 720], offsetY: 0 });
    // Right page visible box x=[480..880], y=[80..560], pdfOffset=(50, 60) -> pdf x=[50..270], y=[60..540], offsetY=80
    expect(slices[1]).toEqual({ page: 2, pageSize: right, rect: [50, 60, 270, 540], offsetY: 80 });
  });

  it('projects embedded PDF pictures from both pages into spread coordinates', () => {
    const space = twoPageSpace(1, 2, () => PAGE, PAGE, NO_CROP);
    const byPage = new Map([
      [1, [{ rect: [40, 50, 300, 400] as const, order: 1, draws: [0, 1] }]],
      [2, [{ rect: [20, 30, 220, 330] as const, order: 4, draws: [4] }]],
    ]);
    expect(spreadPictures(space, byPage)).toEqual([
      { page: 1, rect: [40, 50, 300, 400], order: 1, sourceRect: [40, 50, 300, 400], draws: [0, 1] },
      { page: 2, rect: [620, 30, 820, 330], order: 4, sourceRect: [20, 30, 220, 330], draws: [4] },
    ]);
  });

  it('positions cropped single-page slots and single-sided spread slots accurately in spreadSlotSpace', () => {
    const crop = { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 };
    const slot = { width: 480, height: 640 };

    // Single-page layout with active crop: 1 slot wide, full crop offset applied.
    const single = spreadSlotSpace([0], () => PAGE, slot, crop);
    expect(single.size).toEqual(slot);
    expect(splitSpreadRect(single, [40, 60, 440, 560])).toEqual([
      { page: 0, pageSize: PAGE, rect: [100, 140, 500, 640], offsetY: 0 },
    ]);

    // Cover page in spread layout ([null, 0]): page sits in the right slot; left slot produces no slices.
    const cover = spreadSlotSpace([null, 0], () => PAGE, slot, crop);
    expect(cover.size).toEqual({ width: 960, height: 640 });
    expect(splitSpreadRect(cover, [20, 20, 400, 400])).toEqual([]);
    expect(splitSpreadRect(cover, [500, 40, 900, 500])).toEqual([
      { page: 0, pageSize: PAGE, rect: [80, 120, 480, 580], offsetY: 0 },
    ]);
  });
});

describe('map render scale and edge-to-edge stitching', () => {
  it('computes one crisp scale capped by longSide and the tightest page maxPageScale', () => {
    const small = { width: 400, height: 500 };
    expect(captureScale(300, 200, [small], MAP_SPEC)).toBeCloseTo(4 * (96 / 72), 5);
    expect(captureScale(500, 400, [PAGE], MAP_SPEC)).toBe(5);
    expect(captureScale(1200, 800, [PAGE, PAGE], MAP_SPEC)).toBeCloseTo(4096 / 1200, 5);
    const huge = { width: 6000, height: 8000 };
    expect(captureScale(200, 200, [PAGE, huge], MAP_SPEC)).toBe(0.5);
  });

  it('stitches left and right page bitmaps edge-to-edge with shared height and closes bitmaps', async () => {
    const closeLeft = vi.fn();
    const closeRight = vi.fn();
    const leftBitmap: PageBitmap = { width: 400, height: 601, bitmap: { width: 400, height: 601, close: closeLeft } as unknown as ImageBitmap, rgba: null };
    const rightBitmap: PageBitmap = { width: 350, height: 600, bitmap: { width: 350, height: 600, close: closeRight } as unknown as ImageBitmap, rgba: null };

    const regionImage = vi.fn()
      .mockResolvedValueOnce(leftBitmap)
      .mockResolvedValueOnce(rightBitmap);

    await captureSlices(
      { regionImage, pageSize: () => PAGE },
      [
        { page: 1, pageSize: PAGE, rect: [200, 100, 600, 700], offsetY: 0 },
        { page: 2, pageSize: PAGE, rect: [0, 100, 350, 700], offsetY: 0 },
      ],
      750,
      600,
      MAP_SPEC,
    );

    // Both pages rendered at the exact same scale
    expect(regionImage).toHaveBeenCalledTimes(2);
    expect(regionImage.mock.calls[0]?.[2]).toBe(regionImage.mock.calls[1]?.[2]);
    // Stitched canvas has exact sum of widths and matched min height (no 1px bottom gap)
    expect(createdCanvases).toHaveLength(1);
    expect(createdCanvases[0]?.width).toBe(750);
    expect(createdCanvases[0]?.height).toBe(600);
    expect(createdCanvases[0]?.draws).toEqual([
      { kind: 'drawImage', x: 0, y: 0, width: 400, height: 601 },
      { kind: 'drawImage', x: 400, y: 0, width: 350, height: 600 },
    ]);
    expect(closeLeft).toHaveBeenCalledOnce();
    expect(closeRight).toHaveBeenCalledOnce();
  });

  it('passes draws through for single-page embedded picture captures', async () => {
    const bitmap: PageBitmap = { width: 200, height: 300, bitmap: null, rgba: new Uint8ClampedArray(200 * 300 * 4) };
    const regionImage = vi.fn().mockResolvedValue(bitmap);

    await captureSlices(
      { regionImage, pageSize: () => PAGE },
      [{ page: 2, pageSize: PAGE, rect: [10, 20, 210, 320], draws: [3, 5] }],
      200,
      300,
      MAP_SPEC,
    );

    expect(regionImage).toHaveBeenCalledWith(2, [10, 20, 210, 320], expect.any(Number), [3, 5]);
    expect(createdCanvases[0]?.draws).toEqual([{ kind: 'putImageData', x: 0, y: 0, width: 200, height: 300 }]);
  });

  it('handles vertical offset cleanly when stitching mixed-height spread pages', async () => {
    const left: PageBitmap = { width: 200, height: 400, bitmap: null, rgba: new Uint8ClampedArray(200 * 400 * 4) };
    const right: PageBitmap = { width: 200, height: 300, bitmap: null, rgba: new Uint8ClampedArray(200 * 300 * 4) };
    await stitchBitmaps([{ bitmap: left, offsetY: 0 }, { bitmap: right, offsetY: 50 }]);
    expect(createdCanvases[0]?.width).toBe(400);
    expect(createdCanvases[0]?.height).toBe(400);
    expect(createdCanvases[0]?.draws).toEqual([
      { kind: 'putImageData', x: 0, y: 0, width: 200, height: 400 },
      { kind: 'putImageData', x: 200, y: 50, width: 200, height: 300 },
    ]);
  });
});

describe('showReducer pick action for map tool', () => {
  const run = (actions: readonly ShowAction[], from: ShowState = NO_AREA): ShowState => actions.reduce(showReducer, from);

  it('selects a picked embedded picture as boxed with its source and clears source once resized', () => {
    const picked = showReducer(NO_AREA, {
      type: 'pick',
      page: -1,
      rect: [10, 20, 200, 300],
      source: { page: 1, rect: [10, 20, 200, 300], draws: [2] },
    });
    expect(picked).toEqual({
      kind: 'boxed',
      page: -1,
      rect: [10, 20, 200, 300],
      held: null,
      source: { page: 1, rect: [10, 20, 200, 300], draws: [2] },
    });

    // Moving/resizing changes the rect and drops the embedded picture source
    const moved = run([
      { type: 'hold', grip: 'se', at: { x: 200, y: 300 } },
      { type: 'letGo', rect: [10, 20, 700, 300] },
    ], picked);
    expect(moved).toEqual({ kind: 'boxed', page: -1, rect: [10, 20, 700, 300], held: null });

    // A failed save keeps the picked source so retrying still excludes overlays
    const retried = run([{ type: 'show' }, { type: 'failed' }], picked);
    expect(retried).toEqual(picked);
  });
});
