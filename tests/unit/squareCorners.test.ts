// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { SQUARE_CORNERS_CLASS, uiCorner, watchSquareCorners } from '../../src/app/pixi/utils/squareCorners';

afterEach(() => document.body.classList.remove(SQUARE_CORNERS_CLASS));

it('rounds the map\'s UI until corners turn square, and tells the canvas when they do', async () => {
  const changed = vi.fn();
  const stop = watchSquareCorners(document.body, changed);
  expect(uiCorner(6)).toBe(6);
  document.body.classList.add(SQUARE_CORNERS_CLASS);
  await Promise.resolve();
  expect(uiCorner(6)).toBe(0);
  expect(changed).toHaveBeenCalledTimes(1);
  stop();
});
