import { describe, expect, it } from 'vitest';
import { panelPlace, panelStandsAway, type PanelNeighbour, type PanelPlaceInput } from '../../../src/app/pixi/token-renderer/hud/panelPlace';

/** A token 62 px wide in the middle of a roomy view, at a zoom of 100 %. */
const input = (more: Partial<PanelPlaceInput> = {}): PanelPlaceInput => ({
  radius: 31, clearance: 15, reachUp: 20, reachSide: 20, halfWidth: 90, height: 90, header: 0, wings: 0, neighbours: [],
  view: { minX: -900, minY: -600, maxX: 900, maxY: 600 }, pixel: 1, keepBelow: false, ...more,
});
const token = (x: number, y: number): PanelNeighbour => ({ x, y, radius: 31, below: null });
/** The panel's box once it moved by `shift`. */
const box = (shift: { x: number; y: number }, { radius, clearance, halfWidth, height }: PanelPlaceInput): { left: number; right: number; top: number; bottom: number } =>
  ({ left: shift.x - halfWidth, right: shift.x + halfWidth, top: radius + clearance + shift.y, bottom: radius + clearance + shift.y + height });

describe('where a token\'s panel opens', () => {
  it('is under its token while nothing is in the way', () => {
    expect(panelPlace(input({ neighbours: [token(-70, 0), token(70, 0), token(0, -70)] }))).toEqual({ x: 0, y: 0 });
  });

  it('is beside a token right below, or above the own token, but not on a face', () => {
    const crowded = input({ neighbours: [token(-70, 70), token(0, 70), token(70, 70)] });
    const { left, right, top, bottom } = box(panelPlace(crowded), crowded);
    for (const { x, y, radius } of crowded.neighbours) {
      const across = Math.min(right, x + radius) - Math.max(left, x - radius);
      const down = Math.min(bottom, y + radius) - Math.max(top, y - radius);
      expect(Math.min(across, down)).toBeLessThanOrEqual(0);
    }
  });

  it('never covers its own token, wherever it goes', () => {
    const everywhere = [-140, -70, 0, 70, 140].flatMap((x) => [-140, -70, 0, 70, 140].map((y) => token(x, y))).filter(({ x, y }) => x !== 0 || y !== 0);
    const crowded = input({ neighbours: everywhere });
    const { left, right, top, bottom } = box(panelPlace(crowded), crowded);
    const across = Math.min(right, 31) - Math.max(left, -31);
    const down = Math.min(bottom, 31) - Math.max(top, -31);
    expect(Math.min(across, down)).toBeLessThanOrEqual(0);
  });

  it('stays in the view: above a token at the lower edge, slid in at a side one', () => {
    const low = input({ view: { minX: -900, minY: -900, maxX: 900, maxY: 60 } });
    expect(box(panelPlace(low), low).bottom).toBeLessThanOrEqual(-31);
    const right = input({ view: { minX: -900, minY: -600, maxX: 60, maxY: 600 } });
    expect(box(panelPlace(right), right).right).toBeLessThanOrEqual(61);
  });

  it('keeps room in the view for what comes out beside it under the pointer', () => {
    const view = { minX: -900, minY: -600, maxX: 100, maxY: 600 };
    expect(panelPlace(input({ view }))).toEqual({ x: 0, y: 0 });
    const winged = input({ view, wings: 30 });
    const placed = box(panelPlace(winged), winged);
    expect(placed.right + 30).toBeLessThanOrEqual(101);
    // Still under its token, slid along
    expect(placed.top).toBe(46);
  });

  it('leaves the room above to a tablet\'s bar of actions', () => {
    const low = input({ keepBelow: true, neighbours: [token(0, 70)] });
    expect(box(panelPlace(low), low).bottom).toBeGreaterThan(-31);
  });

  it('is the same on screen at every zoom', () => {
    const near = panelPlace(input({ neighbours: [token(0, 70)] }));
    const zoomedOut = panelPlace({
      radius: 62, clearance: 30, reachUp: 40, reachSide: 40, halfWidth: 180, height: 180, header: 0, wings: 0, neighbours: [{ x: 0, y: 140, radius: 62, below: null }],
      view: { minX: -1800, minY: -1200, maxX: 1800, maxY: 1200 }, pixel: 2, keepBelow: false,
    });
    expect({ x: zoomedOut.x / 2, y: zoomedOut.y / 2 }).toEqual(near);
  });

  it('goes past the whole crowd before it covers a face, and says that it stands away', () => {
    const ring = [-70, 0, 70].flatMap((x) => [-70, 0, 70].map((y) => token(x, y))).filter(({ x, y }) => x !== 0 || y !== 0);
    const crowded = input({ neighbours: ring });
    const shift = panelPlace(crowded);
    const { left, right, top, bottom } = box(shift, crowded);
    for (const { x, y, radius } of ring) {
      expect(Math.min(Math.min(right, x + radius) - Math.max(left, x - radius), Math.min(bottom, y + radius) - Math.max(top, y - radius))).toBeLessThanOrEqual(-5);
    }
    expect(panelStandsAway({ minX: left, maxX: right, minY: top, maxY: bottom }, 31 + 40)).toBe(true);
  });

  it('is measured with the row for its portrait once it goes past others', () => {
    const ring = [-70, 0, 70].map((x) => token(x, 70)).concat([-70, 70].map((x) => token(x, 0)), [-70, 0, 70].map((x) => token(x, -70)));
    // Room under the crowd for the panel alone, not for one with a header
    const view = { minX: -900, minY: -900, maxX: 900, maxY: 31 + 70 + 11 + 90 + 5 };
    expect(panelPlace(input({ neighbours: ring, view })).y).toBeGreaterThan(0);
    expect(panelPlace(input({ neighbours: ring, view, header: 20 })).y).toBeLessThan(0);
    expect(panelPlace(input({ header: 20 }))).toEqual({ x: 0, y: 0 });
  });

  it('stands by its token under, above and beside it', () => {
    const near = 31 + 40;
    expect(panelStandsAway({ minX: -90, maxX: 90, minY: 46, maxY: 136 }, near)).toBe(false);
    expect(panelStandsAway({ minX: -90, maxX: 90, minY: -150, maxY: -60 }, near)).toBe(false);
    expect(panelStandsAway({ minX: 60, maxX: 240, minY: -45, maxY: 45 }, near)).toBe(false);
    expect(panelStandsAway({ minX: 110, maxX: 290, minY: -45, maxY: 45 }, near)).toBe(true);
  });
});
