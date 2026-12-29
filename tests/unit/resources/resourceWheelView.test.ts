// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Graphics, Text } from 'pixi.js';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { ResourceWheelView } from '../../../src/app/pixi/token-renderer/resources/ResourceWheelView';
import { gaugeKeyColor, gaugeTone } from '../../../src/app/pixi/token-renderer/resources/gaugeLook';
import { resourceNumberStyle } from '../../../src/app/pixi/ResourceBarLabel';
import { canvasBadgeColors, canvasGrooveColor } from '../../../src/app/pixi/utils/canvasBadgeColors';
import type { ResourceDefinition } from '../../../src/app/resources/resourceTypes';
import { AMMO, ARMOR } from '../../mocks/resourceFixtures';

/** A page without a theme is a light one, where a resource's colour is deepened. */
const colorOf = ({ color }: ResourceDefinition): number => gaugeTone(Number.parseInt(color.slice(1), 16));
/** The colours a wheel is drawn in, one per fill and stroke that shows. */
function colors(wheel: ResourceWheelView): number[] {
  return wheel.view.children.filter((child): child is Graphics => child instanceof Graphics && child.visible)
    .flatMap((graphics) => graphics.context.instructions.map(({ data }) => (data as { style: { color: number } }).style.color));
}
const written = (wheel: ResourceWheelView): Text => wheel.view.children.find((child): child is Text => child instanceof Text)!;
function wheelFor(definition: ResourceDefinition, current: number, max: number): ResourceWheelView {
  const wheel = new ResourceWheelView(null);
  wheel.update({ definition, value: { current, max }, slot: 2 }, 0, 0, false);
  return wheel;
}

describe('ResourceWheelView', () => {
  let restoreGraphics: () => void;
  beforeEach(() => { restoreGraphics = stubJsdomGraphics(); });
  afterEach(() => restoreGraphics());

  it('fills its ring once in the resource\'s colour, over a groove', () => {
    const drawn = colors(wheelFor(AMMO, 3, 12));
    expect(drawn).toContain(canvasGrooveColor());
    expect(drawn.filter((color) => color === colorOf(AMMO))).toHaveLength(1);
  });

  it('draws no fill when the resource is spent, and keeps its number', () => {
    const wheel = wheelFor(AMMO, 0, 12);
    expect(colors(wheel)).not.toContain(colorOf(AMMO));
    expect(written(wheel).text).toBe('0');
  });

  it('writes its number as the bars write theirs', () => {
    const text = written(wheelFor(AMMO, 3, 12));
    expect(text.text).toBe('3');
    expect(text.style).toBe(resourceNumberStyle(canvasBadgeColors().stroke));
  });

  it.each([5, 0])('shows a static value of %i as a number in a thin ring of its colour, with no empty part and no points', (max) => {
    const wheel = wheelFor(ARMOR, 0, max);
    const drawn = colors(wheel);
    expect(drawn).toContain(gaugeKeyColor(colorOf(ARMOR)));
    expect(drawn).not.toContain(canvasGrooveColor());
    expect(written(wheel).text).toBe(String(max));
  });
});
