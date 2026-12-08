import { describe, expect, it } from 'vitest';
import { cameraBox, grownBox, serves, viewSees, type ShownView } from '../../../src/app/pixi/utils/shownView';
import type { Box } from '../../../src/app/vision/polygonBounds';

/** A camera that shows `width` × `height` world pixels from (`x`, `y`), as pixi-viewport says it. */
function camera(x: number, y: number, width: number, height: number): { getVisibleBounds: () => { x: number; y: number; width: number; height: number } } {
  return { getVisibleBounds: () => ({ x, y, width, height }) };
}

const box = (minX: number, minY: number, maxX: number, maxY: number): Box => ({ minX, minY, maxX, maxY });

describe('what a view shows of the world', () => {
  it('takes the world the camera shows', () => {
    expect(cameraBox(camera(100, 50, 400, 300))).toEqual(box(100, 50, 500, 350));
  });

  it('has no camera part for a camera that shows nothing or cannot say', () => {
    expect(cameraBox(camera(0, 0, 0, 300))).toBeNull();
    expect(cameraBox({})).toBeNull();
  });

  it('sees a box in the camera, edges touching included, and nothing beside it without a player window', () => {
    const view: ShownView = { camera: cameraBox(camera(0, 0, 100, 100)), players: null };
    expect(viewSees(view, box(90, 90, 120, 120))).toBe(true);
    expect(viewSees(view, box(100, 0, 110, 10))).toBe(true);
    expect(viewSees(view, box(101, 0, 110, 10))).toBe(false);
  });

  it('sees what the player window frames far from the camera, and not the world between the two', () => {
    const view: ShownView = { camera: box(0, 0, 100, 100), players: box(1000, 1000, 1200, 1200) };
    expect(viewSees(view, box(1100, 1100, 1110, 1110))).toBe(true);
    expect(viewSees(view, box(500, 500, 510, 510))).toBe(false);
    expect(viewSees({ camera: null, players: box(1000, 1000, 1200, 1200) }, box(1100, 1100, 1110, 1110))).toBe(true);
  });

  it('grows a part by a share of its size and by world pixels on every side', () => {
    expect(grownBox(box(0, 0, 100, 40), { share: 0.5 })).toEqual(box(-50, -20, 150, 60));
    expect(grownBox(box(0, 0, 100, 40), { world: 16 })).toEqual(box(-16, -16, 116, 56));
    expect(grownBox(box(0, 0, 100, 40), { share: 0.5, world: 16 })).toEqual(box(-66, -36, 166, 76));
    const grown: ShownView = { camera: grownBox(box(0, 0, 100, 100), { share: 0.5 }), players: null };
    expect(viewSees(grown, box(140, 10, 160, 20))).toBe(true);
    expect(viewSees(grown, box(160, 10, 200, 20))).toBe(false);
  });

  it('keeps a drawn part while it holds the shown part and not mostly off screen, and while neither exists', () => {
    const drawn = box(-500, -500, 1500, 1500);
    expect(serves(drawn, box(0, 0, 1000, 1000))).toBe(true);
    expect(serves(drawn, box(501, 0, 1501, 1000))).toBe(false);
    // A quarter of its width or height is the least it serves; zoomed in further, it is laid anew.
    expect(serves(drawn, box(0, 0, 500, 500))).toBe(true);
    expect(serves(drawn, box(0, 0, 499, 499))).toBe(false);
    expect(serves(null, null)).toBe(true);
    expect(serves(drawn, null)).toBe(false);
    expect(serves(null, box(0, 0, 1, 1))).toBe(false);
  });
});
