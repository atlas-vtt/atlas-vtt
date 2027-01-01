import { describe, expect, it } from 'vitest';
import { artReach, overReach } from '../../../src/app/ringPanel/overReach';
import { fitZoom, MAX_ERASER_ZOOM, zoomedView } from '../../../src/app/ringPanel/useEraserView';
import type { ShownArt } from '../../../src/app/tokenLooks/shownLook';

const WELL = { width: 400, height: 400 };
/** From the token's middle to its well's edge, in token diameters. */
const EDGE = 0.5 / 0.58;
/** Art that stays in the well, and art that reaches two token diameters down and one to the side. */
const [NEAR, FAR] = [{ x: 0.5, y: 0.5 }, { x: 1, y: 2 }];
const START = { zoom: 1, x: 0, y: 0 };
/** Where the art's point `at`, from its middle and unzoomed, shows. */
const shows = (view: { zoom: number; x: number; y: number }, at: { x: number; y: number }): number[] => [view.x + at.x * view.zoom, view.y + at.y * view.zoom].map(Math.round);

describe('looking closer at the token', () => {
  it('zooms at the pointer: what lies under it stays there', () => {
    const pointer = { x: 120, y: -80 };
    const close = zoomedView(START, 4, pointer, pointer, WELL, NEAR);
    expect([close.zoom, shows(close, pointer)]).toEqual([4, [120, -80]]);
    const closer = zoomedView(close, 1.5, { x: 0, y: 0 }, { x: 0, y: 0 }, WELL, NEAR);
    const under = { x: -close.x / 4, y: -close.y / 4 };
    expect([closer.zoom, shows(closer, under)]).toEqual([6, [0, 0]]);
  });

  it('moves the art with the pointer, never past the edge of its well where all of it lies in there', () => {
    const close = zoomedView(START, 2, { x: 0, y: 0 }, { x: 0, y: 0 }, WELL, NEAR);
    expect(zoomedView(close, 1, { x: 10, y: 10 }, { x: 60, y: -40 }, WELL, NEAR)).toEqual({ zoom: 2, x: 50, y: -50 });
    expect(zoomedView(close, 1, { x: 0, y: 0 }, { x: 900, y: 0 }, WELL, NEAR)).toEqual({ zoom: 2, x: 200, y: 0 });
  });

  it.each([0.5, 1, 3, 8])('brings art that reaches past the well into it at any zoom (%d)', (zoom) => {
    const at = { zoom, x: 0, y: 0 };
    const down = zoomedView(at, 1, { x: 0, y: 0 }, { x: -9000, y: -9000 }, WELL, FAR);
    // The art's far corner, in pixels of the unzoomed well.
    const corner = { x: (FAR.x / EDGE) * 200, y: (FAR.y / EDGE) * 200 };
    const [x, y] = shows(down, corner);
    expect([x! <= 200, y! <= 200]).toEqual([true, true]);
    // And no further: it does not leave the well.
    expect(y).toBeGreaterThan(200 - 0.05 * 400 * 2 * down.zoom - 5);
  });

  it('goes back out to all of the art, the token in the middle', () => {
    const pointer = { x: 150, y: 150 };
    const closest = zoomedView(START, 100, pointer, pointer, WELL, FAR);
    expect(closest.zoom).toBe(MAX_ERASER_ZOOM);
    const out = zoomedView(closest, 0.001, { x: -20, y: 30 }, { x: -20, y: 30 }, WELL, FAR);
    expect([out.zoom, Math.abs(out.x), Math.abs(out.y)]).toEqual([fitZoom(FAR), 0, 0]);
    expect(FAR.y * out.zoom).toBeLessThan(EDGE);
    expect(fitZoom(NEAR)).toBe(1);
  });
});

describe('how far art reaches', () => {
  const art = (scale: number, x = 0, y = 0): ShownArt => ({ picture: null, scale, x, y });
  const TALL = { width: 500, height: 1000 };

  it('goes by its size, its proportions and where it lies', () => {
    expect(artReach(art(2), TALL)).toEqual({ x: 0.5, y: 1 });
    expect(artReach(art(2, 0.3, 0.8), TALL)).toEqual({ x: 0.8, y: 1.8 });
  });

  it('counts for the eraser only where the art comes over the ring', () => {
    const low = art(2, 0, 0.8);
    const up = overReach(low, TALL, { at: 0, width: 60 });
    expect(up.y).toBeCloseTo(0.2, 2);
    const down = overReach(low, TALL, { at: 180, width: 60 });
    expect([down.x, down.y].map((each) => Math.round(each * 100) / 100)).toEqual([0.5, 1.8]);
    expect(overReach(low, TALL, { at: 0, width: 360 })).toEqual(artReach(low, TALL));
  });
});
