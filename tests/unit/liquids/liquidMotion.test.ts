import { describe, expect, it, vi } from 'vitest';
import { seenLiquidFps, seenView } from '../../../src/app/pixi/liquids/viewLiquids';
import { viewSees } from '../../../src/app/pixi/utils/shownView';

describe('how liquids move over time', () => {
  it('counts a surface in view when it lies within half the view\'s size around it', () => {
    const view = seenView({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, null);
    expect(viewSees(view, { minX: 120, minY: 10, maxX: 140, maxY: 20 })).toBe(true);
    expect(viewSees(view, { minX: 160, minY: 10, maxX: 200, maxY: 20 })).toBe(false);
  });

  it('counts a surface the player window frames as in view, wherever the GM looks', () => {
    const gm = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    const far = { minX: 1000, minY: 1000, maxX: 1010, maxY: 1010 };
    expect(viewSees(seenView(gm, null), far)).toBe(false);
    expect(viewSees(seenView(gm, { view: { left: 990, top: 990, right: 1100, bottom: 1100 }, scale: 1 }), far)).toBe(true);
    // Only what the window frames, without the margin the GM's view gets
    expect(viewSees(seenView(gm, { view: { left: 1011, top: 990, right: 1100, bottom: 1100 }, scale: 1 }), far)).toBe(false);
  });

  it('moves surfaces at the rate of whoever sees their cells larger, and asks for the players\' frame only when the GM\'s zoom slows them', () => {
    const players = vi.fn(() => ({ view: { left: 0, top: 0, right: 10, bottom: 10 }, scale: 1 }));
    // The GM zoomed far out: a 70 px cell is 7 points, too small to see move; players at their table see it whole
    expect(seenLiquidFps(30, 70, 0.1, () => null)).toBe(0);
    expect(seenLiquidFps(30, 70, 0.1, players)).toBe(30);
    expect(seenLiquidFps(30, 70, 0.3, () => ({ view: { left: 0, top: 0, right: 1, bottom: 1 }, scale: 0.05 }))).toBe(15);
    players.mockClear();
    expect(seenLiquidFps(30, 70, 1, players)).toBe(30);
    expect(players).not.toHaveBeenCalled();
  });
});
