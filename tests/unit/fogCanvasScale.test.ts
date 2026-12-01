import { describe, expect, it } from 'vitest';
import { fogCanvasScale, fogCoverGrowth } from '../../src/app/pixi/fog/FogCanvasCompositor';
import { DESKTOP_BUDGETS, MOBILE_BUDGETS } from '../../src/app/platform/deviceBudgets';

describe('the scale of the fog\'s canvas', () => {
  it('is the scale asked for on a desktop for every map up to 10,000 px a side, with the canvas\' room around it', () => {
    const desktop = (width: number, height: number): number => fogCanvasScale({ width, height }, 0.5, DESKTOP_BUDGETS.fogCanvasSide, DESKTOP_BUDGETS.fogCanvasPixels);
    expect(desktop(2400, 1800)).toBe(0.5);
    expect(desktop(8400, 8400)).toBe(0.5);
    expect(desktop(10400, 10400)).toBe(0.5);
    expect(desktop(7400, 11400)).toBe(0.5);
    expect(desktop(8400, 400)).toBe(0.5);
    expect(desktop(16000, 4400)).toBe(0.5);
  });

  it('is coarser on a desktop for a larger map, whose canvas then holds as many pixels as the budget, never more', () => {
    const desktop = (width: number, height: number): number => fogCanvasScale({ width, height }, 0.5, DESKTOP_BUDGETS.fogCanvasSide, DESKTOP_BUDGETS.fogCanvasPixels);
    // A 20,000 px map: a canvas pixel for 3.9 map pixels
    expect(Math.round(20400 * desktop(20400, 20400))).toBe(5200);
    expect(1 / desktop(20400, 20400)).toBeCloseTo(3.923, 3);
    for (const [width, height] of [[10401, 10401], [20400, 20400], [14000, 9000], [60400, 4400], [12000, 12000]] as const) {
      const scale = desktop(width, height);
      const pixels = Math.round(width * scale) * Math.round(height * scale);
      expect(scale).toBeLessThan(0.5);
      expect(pixels).toBeLessThanOrEqual(DESKTOP_BUDGETS.fogCanvasPixels);
      expect(pixels).toBeGreaterThan(DESKTOP_BUDGETS.fogCanvasPixels * 0.998);
    }
  });

  it('is the same on a tablet while the canvas stays within its longest side', () => {
    expect(fogCanvasScale({ width: 4400, height: 3400 }, 0.5, MOBILE_BUDGETS.fogCanvasSide)).toBe(0.5);
    expect(fogCanvasScale({ width: 6144, height: 100 }, 0.5, MOBILE_BUDGETS.fogCanvasSide)).toBe(0.5);
  });

  it('is coarser on a tablet for a map whose canvas would be longer, so that the canvas has that side', () => {
    const bounds = { width: 8592, height: 4296 };
    const scale = fogCanvasScale(bounds, 0.5, MOBILE_BUDGETS.fogCanvasSide);
    expect(scale).toBeLessThan(0.5);
    expect(Math.round(bounds.width * scale)).toBe(3072);
    expect(Math.round(bounds.height * scale)).toBe(1536);
  });

  it('leaves the blurred copy of the widest edge room within the canvas every iPadOS draws on', () => {
    // The blur's reach is the edge's width at the canvas' scale, on either side (`drawAround`).
    const widestEdge = 300 * 0.5;
    expect(MOBILE_BUDGETS.fogCanvasSide + 2 * Math.ceil(widestEdge)).toBeLessThanOrEqual(4096);
  });
});

describe('how far a coarser fog canvas grows the fog past its outline', () => {
  it('is nothing at the scale asked for', () => {
    expect(fogCoverGrowth(0.5, 0.5)).toBe(0);
  });

  it('is the reach of a coarse pixel into the picture and of a fine one, in coarse pixels', () => {
    // Half a pixel's diagonal and a sample's whole pixel along either axis: 2.12 of each
    expect(fogCoverGrowth(0.25, 0.5)).toBeCloseTo(2.121 * 1.5, 2);
    expect(fogCoverGrowth(0.499, 0.5)).toBeCloseTo(2.121 * 2, 2);
    expect(fogCoverGrowth(0.01, 0.5)).toBeCloseTo(2.121, 1);
  });

  it('is about 12.6 map pixels for a 20,000 px map on a desktop', () => {
    const scale = fogCanvasScale({ width: 20400, height: 20400 }, 0.5, DESKTOP_BUDGETS.fogCanvasSide, DESKTOP_BUDGETS.fogCanvasPixels);
    expect(fogCoverGrowth(scale, 0.5) / scale).toBeCloseTo(12.6, 1);
  });
});
