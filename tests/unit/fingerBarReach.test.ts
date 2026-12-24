import { describe, expect, it } from 'vitest';
import { ResourceBarHitArea } from '../../src/app/pixi/ResourceBarHitArea';
import { hudLayout } from '../../src/app/pixi/token-renderer/hud/hudLayout';
import { FINGER_STEPPER_SIZE, PANEL } from '../../src/app/pixi/token-renderer/hud/panelSize';
import type { ResourceSlot } from '../../src/app/pixi/token-renderer/resources/ResourceStack';
import { fingerBarReach, stepperLayout } from '../../src/app/pixi/token-renderer/resources/stepperLayout';

/** Three bars as a selected token's panel has them under a finger. */
const { barTops } = hudLayout({ bars: 3, named: true, restingName: 1, panel: 1, buttons: 1, scale: 1, restingScale: 1, finger: true, clearance: PANEL.clearance, above: null, tuck: 0 });
const bars = barTops.map((top, index): ResourceSlot => ({ key: `bar-${index}`, kind: 'bar', left: -PANEL.barWidth / 2, top, width: PANEL.barWidth, height: PANEL.row }));

describe('the band a finger presses a resource bar in', () => {
  it('is a finger\'s height round the bar\'s middle, and no band meets the next', () => {
    const reaches = bars.map(fingerBarReach);
    reaches.forEach(({ top, bottom }, index) => {
      const slot = bars[index]!;
      expect(bottom - top).toBeCloseTo(FINGER_STEPPER_SIZE);
      expect((top + bottom) / 2).toBeCloseTo(slot.top + slot.height / 2);
      if (index > 0) expect(top).toBeGreaterThanOrEqual(reaches[index - 1]!.bottom);
    });
  });

  it('never reaches a +/- button: the buttons stand past the bar\'s ends, the band between them', () => {
    for (const slot of bars) {
      const { size, minusX, plusX } = stepperLayout(slot, true);
      expect(minusX + size / 2).toBeLessThanOrEqual(slot.left);
      expect(plusX - size / 2).toBeGreaterThanOrEqual(slot.left + slot.width);
    }
  });
});

describe('a resource bar\'s overlay', () => {
  const hp = bars[0]!;
  const { top, bottom } = fingerBarReach(hp);

  it('takes a finger\'s press in its band, between the bar\'s ends', () => {
    const overlay = new ResourceBarHitArea(0xff0000);
    overlay.layout(hp, { top, bottom });
    const takes = (x: number, y: number): boolean => overlay.hitArea?.contains(x, y) === true;
    expect(takes(0, hp.top + 1)).toBe(true);
    expect(takes(0, top + 0.1)).toBe(true);
    expect(takes(0, bottom - 0.1)).toBe(true);
    expect(takes(0, bottom + 0.5)).toBe(false);
    expect(takes(0, top - 0.5)).toBe(false);
    // Past its ends stand its buttons.
    expect(takes(hp.left - 1, hp.top + 1)).toBe(false);
    expect(takes(hp.left + hp.width + 1, hp.top + 1)).toBe(false);
    overlay.destroy();
  });

  it('is pressed where it is drawn by a mouse: it has no band', () => {
    const overlay = new ResourceBarHitArea(0xff0000);
    overlay.layout(hp);
    expect(overlay.hitArea).toBeNull();
    overlay.layout(hp, { top, bottom });
    expect(overlay.hitArea).not.toBeNull();
    overlay.layout(hp);
    expect(overlay.hitArea).toBeNull();
    overlay.destroy();
  });
});
