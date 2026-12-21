import { describe, expect, it } from 'vitest';
import { CASCADE_STEP, cascadeRect, clampRect, firstRect, MIN_PANEL, moveRect, resizeRect, widened } from '../../src/panels/panelGeometry';

const layer = { width: 1600, height: 1000 };

describe('a floating panel\'s box', () => {
  it('opens the first time centred, at about 60 % of the layer\'s width and 80 % of its height', () => {
    expect(firstRect(layer)).toEqual({ x: 320, y: 100, width: 960, height: 800 });
  });

  it('is never smaller than the minimum, and never outside the layer', () => {
    expect(clampRect({ x: -50, y: 900, width: 100, height: 100 }, layer)).toEqual({ x: 0, y: 1000 - MIN_PANEL.height, ...MIN_PANEL });
    expect(clampRect({ x: 1500, y: 0, width: 800, height: 600 }, layer)).toEqual({ x: 800, y: 0, width: 800, height: 600 });
  });

  it('shrinks to a layer smaller than the minimum, and is left alone by a layer not laid out', () => {
    expect(clampRect({ x: 10, y: 10, width: 800, height: 600 }, { width: 400, height: 300 })).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    const rect = { x: 10, y: 10, width: 800, height: 600 };
    expect(clampRect(rect, { width: 0, height: 0 })).toBe(rect);
  });

  it('opens a cascade step down and right of panels standing on its box', () => {
    const rect = { x: 100, y: 100, width: 600, height: 400 };
    const once = { ...rect, x: 100 + CASCADE_STEP, y: 100 + CASCADE_STEP };
    expect(cascadeRect(rect, [], layer)).toEqual(rect);
    expect(cascadeRect(rect, [rect], layer)).toEqual(once);
    expect(cascadeRect(rect, [rect, once], layer)).toEqual({ ...rect, x: 100 + 2 * CASCADE_STEP, y: 100 + 2 * CASCADE_STEP });
  });

  it('opens a cascade step away from a panel of another size around the same middle', () => {
    const rect = { x: 100, y: 100, width: 600, height: 400 };
    expect(cascadeRect(rect, [{ x: 250, y: 100, width: 300, height: 400 }], layer)).toEqual({ ...rect, x: 100 + CASCADE_STEP, y: 100 + CASCADE_STEP });
  });

  it('starts the cascade again at the top left where a step would leave the layer', () => {
    const corner = { x: 1000, y: 600, width: 600, height: 400 };
    expect(cascadeRect(corner, [corner], layer)).toEqual({ ...corner, x: 0, y: 0 });
  });

  it('moves with the pointer and stops at the layer\'s edges', () => {
    const rect = { x: 100, y: 100, width: 600, height: 400 };
    expect(moveRect(rect, 50, -20, layer)).toEqual({ ...rect, x: 150, y: 80 });
    expect(moveRect(rect, 5000, 5000, layer)).toEqual({ ...rect, x: 1000, y: 600 });
  });

  it('resizes by the edge or corner pressed, keeping the opposite edges where they are', () => {
    const rect = { x: 200, y: 200, width: 600, height: 400 };
    expect(resizeRect(rect, 'e', 100, 999, layer)).toEqual({ ...rect, width: 700 });
    expect(resizeRect(rect, 'w', -100, 0, layer)).toEqual({ ...rect, x: 100, width: 700 });
    expect(resizeRect(rect, 'nw', 50, -50, layer)).toEqual({ x: 250, y: 150, width: 550, height: 450 });
    expect(resizeRect(rect, 'se', 20, 30, layer)).toEqual({ ...rect, width: 620, height: 430 });
  });

  it('resizes no smaller than the minimum and no further than the layer', () => {
    const rect = { x: 200, y: 200, width: 600, height: 400 };
    expect(resizeRect(rect, 'w', 500, 0, layer)).toEqual({ ...rect, x: 800 - MIN_PANEL.width, width: MIN_PANEL.width });
    expect(resizeRect(rect, 'n', 0, 300, layer)).toEqual({ ...rect, y: 600 - MIN_PANEL.height, height: MIN_PANEL.height });
    expect(resizeRect(rect, 'se', 5000, 5000, layer)).toEqual({ ...rect, width: 1400, height: 800 });
    expect(resizeRect(rect, 'nw', -5000, -5000, layer)).toEqual({ x: 0, y: 0, width: 800, height: 600 });
  });

  it('grows from its middle, or from its left edge staying put only where the layer has room at its right, and shrinks back the same way', () => {
    const rect = { x: 400, y: 100, width: 800, height: 600 };
    expect(widened(rect, 200, layer)).toEqual({ ...rect, x: 300, width: 1000 });
    expect(widened(rect, 264, layer, 'start')).toEqual({ ...rect, width: 1064 });
    expect(widened({ ...rect, width: 1064 }, -264, layer, 'start')).toEqual(rect);
    expect(widened({ ...rect, x: 600 }, 264, layer, 'start')).toBeNull();
    expect(widened(rect, 900, layer)).toBeNull();
  });
});
