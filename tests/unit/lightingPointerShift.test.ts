import { describe, expect, it, vi } from 'vitest';
import { lightingPointerLayers } from '../../src/app/pixi/lighting/lightingPointer';
import type { DoorIcons } from '../../src/app/pixi/lighting/DoorIcons';
import type { LightInteraction } from '../../src/app/pixi/lighting/LightInteraction';
import type { LightingModes } from '../../src/app/pixi/lighting/LightingModes';
import type { WallEditor } from '../../src/app/pixi/lighting/WallEditor';

/** The lights' layer with the lighting tool's walls editor shown, and whether it leaves markers in reach of a press. */
function lightLayer(drawingChain: boolean): { press: (keys: { shiftKey?: boolean; ctrlKey?: boolean }) => boolean | undefined } {
  const pointerDown = vi.fn((_point: unknown, _event: unknown, blocked?: boolean) => !blocked);
  const editor = { shown: true, drawingChain, handleAt: () => false };
  const { lights } = lightingPointerLayers({
    lights: { pointerDown } as unknown as LightInteraction,
    editor: editor as unknown as WallEditor,
    modes: { active: false } as unknown as LightingModes,
    doors: {} as DoorIcons,
    wallMenu: () => undefined,
    wallMenuAt: () => false,
    doorMenu: () => undefined,
  });
  return {
    press: ({ shiftKey = false, ctrlKey = false }) => {
      pointerDown.mockClear();
      lights.pointerDown(10, 10, { shiftKey, ctrlKey, metaKey: false, altKey: false } as unknown as Parameters<typeof lights.pointerDown>[2]);
      return pointerDown.mock.calls[0]?.[2];
    },
  };
}

describe('Shift on a light with the lighting tool', () => {
  it('leaves the light in reach, so Shift-click adds it to the selection', () => {
    expect(lightLayer(false).press({ shiftKey: true })).toBe(false);
  });

  it('draws past lights while a chain of walls is under way', () => {
    expect(lightLayer(true).press({ shiftKey: true })).toBe(true);
    expect(lightLayer(true).press({})).toBe(false);
  });
});
