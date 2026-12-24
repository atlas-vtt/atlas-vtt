// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Graphics, Text } from 'pixi.js';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { canvasWellColor } from '../../../src/app/pixi/utils/canvasBadgeColors';
import { ResourceWheelView } from '../../../src/app/pixi/token-renderer/resources/ResourceWheelView';
import { RESOURCE_NUMBER_STYLE } from '../../../src/app/pixi/ResourceBarLabel';
import { AMMO, ARMOR } from '../../mocks/resourceFixtures';

interface Drawn { color: number; shapes: string[] }

/** What the wheel drew: each fill and stroke with its colour and the shapes of its path. */
function drawn(wheel: ResourceWheelView): Drawn[] {
  const ring = wheel.view.children[0] as Graphics;
  return ring.context.instructions.map((instruction) => {
    const { style, path } = instruction.data as { style: { color: number }; path: { instructions: Array<{ action: string }> } };
    return { color: style.color, shapes: path.instructions.map(({ action }) => action) };
  });
}
const AMMO_COLOR = Number.parseInt(AMMO.color.slice(1), 16);
const wheelFor = (current: number, max: number): ResourceWheelView => {
  const wheel = new ResourceWheelView();
  wheel.update({ definition: AMMO, value: { current, max }, slot: 2 }, 0, 0);
  return wheel;
};

describe('ResourceWheelView', () => {
  let restoreGraphics: () => void;
  beforeEach(() => { restoreGraphics = stubJsdomGraphics(); });
  afterEach(() => restoreGraphics());

  it('fills its ring once in the resource\'s colour, over a dark well', () => {
    const shapes = drawn(wheelFor(3, 12));
    expect(shapes.some(({ color }) => color === canvasWellColor())).toBe(true);
    expect(shapes.filter(({ color }) => color === AMMO_COLOR)).toHaveLength(1);
  });

  it('draws no fill when the resource is spent', () => {
    expect(drawn(wheelFor(0, 12)).filter(({ color }) => color === AMMO_COLOR)).toEqual([]);
  });

  it('writes its number as the bars write theirs', () => {
    const text = wheelFor(3, 12).view.children[1] as Text;
    expect(text.text).toBe('3');
    expect(text.style.fontSize).toBe(RESOURCE_NUMBER_STYLE.fontSize);
    expect(text.style.fontWeight).toBe(RESOURCE_NUMBER_STYLE.fontWeight);
  });

  it('shows a static value as a whole ring around its number, undivided', () => {
    const wheel = new ResourceWheelView();
    wheel.update({ definition: ARMOR, value: { current: 0, max: 5 }, slot: 2 }, 0, 0);
    const color = Number.parseInt(ARMOR.color.slice(1), 16);
    expect(drawn(wheel).filter((shape) => shape.color === color)).toHaveLength(1);
    // No lines between points: five is a number here, not five points to spend
    expect(drawn(wheel).filter(({ shapes }) => shapes.includes('lineTo'))).toEqual([]);
    expect((wheel.view.children[1] as Text).text).toBe('5');
  });

  it('shows a static value of 0 as a whole ring around a 0', () => {
    const wheel = new ResourceWheelView();
    wheel.update({ definition: ARMOR, value: { current: 0, max: 0 }, slot: 2 }, 0, 0);
    const color = Number.parseInt(ARMOR.color.slice(1), 16);
    expect(drawn(wheel).filter((shape) => shape.color === color)).toHaveLength(1);
    expect((wheel.view.children[1] as Text).text).toBe('0');
  });
});
