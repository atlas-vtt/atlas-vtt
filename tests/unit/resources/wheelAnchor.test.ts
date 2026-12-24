import { describe, expect, it } from 'vitest';
import { wheelAnchor, type WheelAnchorInput } from '../../../src/app/pixi/token-renderer/resources/wheelAnchor';
import { wheelSlot } from '../../../src/app/pixi/token-renderer/resources/wheelGeometry';
import { PANEL } from '../../../src/app/pixi/token-renderer/hud/panelSize';
import { hudLayout } from '../../../src/app/pixi/token-renderer/hud/hudLayout';
import { getTokenRingCenterRadius } from '../../../src/app/pixi/token-renderer/tokenRingMetrics';
import { computeTokenPixelSize, NAMEPLATE_HEIGHT, RESIZE_HANDLE_SIZE, selectedTokenUIScale, tokenUIScale } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { barDimensions } from '../../../src/app/styles/designTokens';

interface Box { left: number; top: number; right: number; bottom: number }

const GRID = 70;
const { width: BAR_WIDTH, height: BAR_HEIGHT, gap: BAR_GAP } = barDimensions.token;
const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const square = (x: number, y: number, radius: number): Box => ({ left: x - radius, top: y - radius, right: x + radius, bottom: y + radius });

/** Everything of a token's UI the wheels must not cover in world units from its centre, laid out as the token UI draws it. */
function obstacles(input: WheelAnchorInput, bars: number): Box[] {
  const { spriteSize, uiScale: s, nameplateHalfWidth, panel } = input;
  const bottom = spriteSize / 2;
  const ring = getTokenRingCenterRadius(spriteSize, 4, 1);
  const handle = (RESIZE_HANDLE_SIZE / 2) * tokenUIScale(spriteSize);
  if (panel?.share === 1) return [{ left: -panel.halfWidth * s, right: panel.halfWidth * s, top: bottom + panel.top * s, bottom: bottom + panel.bottom * s }];
  const boxes = [square(ring, 0, handle), square(-ring, 0, handle), square(0, -ring, handle),
    { left: -nameplateHalfWidth * s, right: nameplateHalfWidth * s, top: bottom - NAMEPLATE_HEIGHT * s, bottom }];
  for (let bar = 0; bar < bars; bar++) {
    const top = bottom + (2 + bar * (BAR_HEIGHT + BAR_GAP)) * s;
    boxes.push({ left: (-BAR_WIDTH / 2) * s, right: (BAR_WIDTH / 2) * s, top, bottom: top + BAR_HEIGHT * s });
  }
  return boxes;
}

/** The four wheels, in world units from the token's centre. */
function wheels(input: WheelAnchorInput): Box[] {
  const anchor = wheelAnchor(input);
  return [2, 3, 4, 5].map((slot) => {
    const { kind, left, top, width, height } = wheelSlot(`w${slot}`, slot);
    const x = kind === 'wheel-left' ? -anchor.x : anchor.x;
    const s = input.uiScale;
    return { left: x + left * s, right: x + (left + width) * s, top: anchor.y + top * s, bottom: anchor.y + (top + height) * s };
  });
}

const barsBottomOf = (bars: number): number => (bars === 0 ? 0 : 2 + bars * BAR_HEIGHT + (bars - 1) * BAR_GAP);

function input(bars: number, uiScale: number, overrides: Partial<WheelAnchorInput> = {}): WheelAnchorInput {
  return { spriteSize: computeTokenPixelSize(GRID, 1), gridSize: GRID, ringScale: 1, uiScale, barsBottom: barsBottomOf(bars),
    nameplateHalfWidth: 20, panel: null, ...overrides };
}

/** The selected token's panel under two bars, `share` of the way there. */
function panelAt(share: number): NonNullable<WheelAnchorInput['panel']> {
  const { panel } = hudLayout({ bars: 2, named: true, restingName: 1, panel: 1, buttons: 1, scale: 2.25, restingScale: 1, finger: false, clearance: PANEL.clearance, above: null, tuck: 0 });
  return { top: panel!.y, bottom: panel!.y + panel!.height, halfWidth: panel!.width / 2, share };
}

describe('wheelAnchor', () => {
  // Resting, and a selected token's UI at zooms where it grows past its resting size
  const scales = [1, ...[2.25, 1.5, 1, 0.6, 0.3].map((zoom) => selectedTokenUIScale(1, zoom))];

  it.each(scales.flatMap((scale) => [0, 1, 2].map((bars) => [scale, bars])))('covers nothing of the token UI at scale %s with %s bars', (scale, bars) => {
    for (const nameplateHalfWidth of [0, 20, 48]) {
      const layout = input(bars, scale, { nameplateHalfWidth });
      const covered = obstacles(layout, bars);
      for (const wheel of wheels(layout)) expect(covered.some((box) => overlaps(wheel, box))).toBe(false);
    }
  });

  it.each([0, 1, 2])('centres both columns on the token and its %s bars', (bars) => {
    for (const scale of scales) {
      const layout = input(bars, scale);
      const top = -layout.spriteSize / 2;
      const bottom = layout.spriteSize / 2 + layout.barsBottom * scale;
      const [upperRight, lowerRight, upperLeft, lowerLeft] = wheels(layout);
      expect((upperRight!.top + lowerRight!.bottom) / 2).toBeCloseTo((top + bottom) / 2);
      // The left column is the right one's mirror
      expect([upperLeft!.top, lowerLeft!.top]).toEqual([upperRight!.top, lowerRight!.top]);
      expect(upperLeft!.right).toBeCloseTo(-upperRight!.left);
    }
  });

  it('frames a selected token with two bars: the column is as tall as the token and its bars', () => {
    const layout = input(2, selectedTokenUIScale(1, 0.6));
    const [upper, lower] = wheels(layout);
    const groupHeight = layout.spriteSize + layout.barsBottom * layout.uiScale;
    expect((lower!.bottom - upper!.top) / groupHeight).toBeGreaterThan(0.9);
    expect((lower!.bottom - upper!.top) / groupHeight).toBeLessThan(1.15);
  });

  it('stands just past the resize button at rest, as before', () => {
    const layout = input(2, 1);
    const ring = getTokenRingCenterRadius(layout.spriteSize, 4, 1);
    expect(wheelAnchor(layout).x).toBeCloseTo(ring + RESIZE_HANDLE_SIZE / 2);
  });

  it('moves out with a long nameplate', () => {
    expect(wheelAnchor(input(2, 1, { nameplateHalfWidth: 80 })).x).toBeCloseTo(80);
  });

  it('stands at the open panel\'s sides, centred on it, and glides there', () => {
    const at = (share: number): WheelAnchorInput => input(2, 2.25, { panel: panelAt(share) });
    const open = at(1);
    const covered = obstacles(open, 2);
    const [upper, lower] = wheels(open);
    for (const wheel of wheels(open)) expect(covered.some((box) => overlaps(wheel, box))).toBe(false);
    expect((upper!.top + lower!.bottom) / 2).toBeCloseTo((covered[0]!.top + covered[0]!.bottom) / 2);
    expect(wheelAnchor(at(0))).toEqual(wheelAnchor(input(2, 2.25)));
    const half = wheelAnchor(at(0.5));
    expect(half.y).toBeCloseTo((wheelAnchor(at(0)).y + wheelAnchor(open).y) / 2);
  });

  it('stays clear of the resize button on a large token, which scales with the token', () => {
    for (const size of [1.5, 2.5]) {
      const layout = input(2, selectedTokenUIScale(1, 1), { spriteSize: computeTokenPixelSize(GRID, size) });
      const covered = obstacles(layout, 2);
      for (const wheel of wheels(layout)) expect(covered.some((box) => overlaps(wheel, box))).toBe(false);
    }
  });
});
