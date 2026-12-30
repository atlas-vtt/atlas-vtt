import { expect, it } from 'vitest';
import { MAX_ERASER_ZOOM, WHOLE_VIEW, zoomedView } from '../../../src/app/ringPanel/useEraserView';

const WELL = { width: 400, height: 400 };
/** Where the art's point `at`, from its middle and unzoomed, shows. */
const shows = (view: { zoom: number; x: number; y: number }, at: { x: number; y: number }): number[] => [view.x + at.x * view.zoom, view.y + at.y * view.zoom].map(Math.round);

it('zooms at the pointer: what lies under it stays there', () => {
  const pointer = { x: 120, y: -80 };
  const close = zoomedView(WHOLE_VIEW, 4, pointer, pointer, WELL);
  expect([close.zoom, shows(close, pointer)]).toEqual([4, [120, -80]]);
  const closer = zoomedView(close, 1.5, { x: 0, y: 0 }, { x: 0, y: 0 }, WELL);
  const under = { x: -close.x / 4, y: -close.y / 4 };
  expect([closer.zoom, shows(closer, under)]).toEqual([6, [0, 0]]);
});

it('moves the art with the pointer, never past the edge of its well', () => {
  const close = zoomedView(WHOLE_VIEW, 2, { x: 0, y: 0 }, { x: 0, y: 0 }, WELL);
  expect(zoomedView(close, 1, { x: 10, y: 10 }, { x: 60, y: -40 }, WELL)).toEqual({ zoom: 2, x: 50, y: -50 });
  expect(zoomedView(close, 1, { x: 0, y: 0 }, { x: 900, y: 0 }, WELL)).toEqual({ zoom: 2, x: 200, y: 0 });
});

it('goes no closer than its limit, and back out to all of the token in its place', () => {
  const pointer = { x: 150, y: 150 };
  const closest = zoomedView(WHOLE_VIEW, 100, pointer, pointer, WELL);
  expect(closest.zoom).toBe(MAX_ERASER_ZOOM);
  const out = zoomedView(closest, 0.001, { x: -20, y: 30 }, { x: -20, y: 30 }, WELL);
  expect([out.zoom, Math.abs(out.x), Math.abs(out.y)]).toEqual([1, 0, 0]);
});
