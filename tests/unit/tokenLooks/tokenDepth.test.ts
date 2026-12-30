import { describe, expect, it } from 'vitest';
import { lookParts } from '../../../src/app/online/gm/looks/sharedLook';
import { parseLookTable } from '../../../src/app/online/protocol/looks';
import { bodyHeights } from '../../../src/app/pixi/token-renderer/look/depth/bodyHeights';
import { annulusOf, tightHullOf } from '../../../src/app/pixi/token-renderer/look/depth/hull';
import { FULL_WIDTH, GROUND, LEANS, RELIEF, WALL, WITHIN } from '../../../src/app/pixi/token-renderer/look/depth/relief';
import { LAMP_HEIGHT, LAMP_REACH, LAMP_RISE } from '../../../src/app/pixi/token-renderer/look/depth/lamps';
import { thrownBy } from '../../../src/app/pixi/token-renderer/look/depth/thrownShadows';
import { lookWith } from '../../../src/app/ringPanel/ringPanelModel';
import { readTokenLook } from '../../../src/app/tokenLooks/readLook';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';

const depthOf = (placed: { depth?: boolean }, library: { depth?: boolean } | null): boolean =>
  resolveShownLook({ look: placed }, library && { look: library }, null, () => null).depth;

describe('a token\'s depth', () => {
  it('is its library token\'s until the placed one says otherwise', () => {
    expect(depthOf({}, null)).toBe(false);
    expect(depthOf({}, { depth: true })).toBe(true);
    expect(depthOf({ depth: false }, { depth: true })).toBe(false);
    expect(depthOf({ depth: true }, {})).toBe(true);
  });

  it('is stored flat only where the library token would bring it', () => {
    expect(lookWith(undefined, { depth: true })).toEqual({ depth: true });
    expect(lookWith({ depth: true }, { depth: false })).toBeUndefined();
    expect(lookWith({ depth: true }, { depth: false }, { depth: true })).toEqual({ depth: false });
  });

  it('is left out of a stored look that says it wrongly', () => {
    expect(readTokenLook({ ring: null, depth: 'much' })).toEqual({ ring: null });
    const kept = { ring: null, depth: false };
    expect(readTokenLook(kept)).toBe(kept);
  });

  it('reaches players, for whom a flat look is told as before', () => {
    const shown = resolveShownLook({ look: { depth: true } }, null, null, () => null);
    const parts = lookParts(shown, () => null);
    expect(parts).toEqual({ ring: null, rest: { depth: true } });
    expect(lookParts({ ...shown, depth: false }, () => null)).toBe('plain');
    const read = (depth: unknown): unknown => parseLookTable({ looks: { '0123456789ab': { ring: null, depth } } }).looks;
    expect(read(true)).toEqual({ '0123456789ab': { ring: null, depth: true } });
    expect(read('much')).toEqual({});
  });

  it('and in a token\'s own art where its whole art is longer than a page draws, which would lie elsewhere held to that range', () => {
    const at = (scale: number): unknown => lookParts(resolveShownLook({ look: { art: { picture: 'orc.webp', scale, x: 0, y: 2 }, over: 'top', depth: true } }, null, null, () => null), () => ({ id: 'orc' } as never));
    expect(at(3)).toMatchObject({ rest: { art: { scale: 3, y: 2 }, over: { at: 0, width: 180 } } });
    expect(at(3.1)).toEqual({ ring: null, rest: { depth: true } });
  });
});

/** A picture of `side` cells whose alpha and grey `at` gives. */
function drawn(side: number, at: (x: number, y: number) => readonly [grey: number, alpha: number]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const [grey, alpha] = at(i % side, Math.floor(i / side));
    rgba.set([grey, grey, grey, alpha], i * 4);
  }
  return rgba;
}

describe('how far a figure stands out', () => {
  const SIDE = 64;
  const height = (heights: Uint8Array, x: number, y: number): number => heights[y * SIDE + x]!;

  it('rises from its edge to its thickest part, and a thin limb stays lower than the body', () => {
    // A disc of radius 16 with an arm 4 cells thick reaching right.
    const heights = bodyHeights(drawn(SIDE, (x, y) => [120, Math.hypot(x - 24, y - 32) < 16 || (x > 24 && x < 60 && Math.abs(y - 32) < 2) ? 255 : 0]), SIDE, SIDE);
    expect(height(heights, 24, 32)).toBeGreaterThan(200);
    expect(height(heights, 24, 32)).toBeGreaterThan(height(heights, 36, 32));
    expect(height(heights, 52, 32)).toBeLessThan(height(heights, 24, 32) / 2);
    expect(height(heights, 24, 4)).toBe(0);
  });

  it('takes a body of slime for a body, and a painted shadow beside a solid one for none', () => {
    const slime = bodyHeights(drawn(SIDE, (x, y) => [120, Math.hypot(x - 32, y - 32) < 18 ? 130 : 0]), SIDE, SIDE);
    expect(height(slime, 32, 32)).toBeGreaterThan(200);
    const shaded = bodyHeights(drawn(SIDE, (x, y) => [120, Math.hypot(x - 22, y - 32) < 14 ? 255 : Math.hypot(x - 48, y - 32) < 9 ? 90 : 0]), SIDE, SIDE);
    expect(height(shaded, 22, 32)).toBeGreaterThan(200);
    expect(height(shaded, 48, 32)).toBeLessThan(10);
  });

  it('stays high where the picture\'s edge cuts the figure off', () => {
    const heights = bodyHeights(drawn(SIDE, (x, y) => [120, Math.abs(x - 32) < 12 && y > 20 ? 255 : 0]), SIDE, SIDE);
    expect(height(heights, 32, 63)).toBeGreaterThan(200);
  });

  it('takes the figure of a painted scene from what differs from its rim, and is flat where nothing does', () => {
    const scene = bodyHeights(drawn(SIDE, (x, y) => [Math.hypot(x - 32, y - 32) < 14 ? 30 : 210, 255]), SIDE, SIDE);
    expect(height(scene, 32, 32)).toBeGreaterThan(200);
    expect(height(scene, 6, 6)).toBe(0);
    expect(Math.max(...bodyHeights(drawn(SIDE, () => [210, 255]), SIDE, SIDE))).toBe(0);
  });

  it('lets a painted scene without a clear figure rise toward its middle', () => {
    // Stripes to the very rim: nothing says what the figure is.
    const heights = bodyHeights(drawn(SIDE, (x) => [Math.floor(x / 8) % 2 ? 20 : 235, 255]), SIDE, SIDE);
    expect(height(heights, 32, 32)).toBeGreaterThan(120);
    expect(height(heights, 32, 8)).toBeLessThan(height(heights, 32, 32) - 40);
    expect(height(heights, 0, 0)).toBeLessThan(height(heights, 32, 32) / 2);
  });

  it('never rises faster than the parallax can follow without folding the art', () => {
    const heights = bodyHeights(drawn(SIDE, (x) => [120, x > 20 ? 255 : 0]), SIDE, SIDE);
    let steepest = 0;
    for (let x = 1; x < SIDE; x++) steepest = Math.max(steepest, Math.abs(height(heights, x, 32) - height(heights, x - 1, 32)) / 255);
    const range = RELIEF.high - RELIEF.low;
    // Heights a radius: across the figure's edge, and round the token across an end of its slice, steepest at 0.8 radii (0.92 of the lean).
    const body = (steepest * SIDE * RELIEF.body * range) / FULL_WIDTH;
    const lean = ((1 - RELIEF.body) * range * 1.5 * 0.92) / (((LEANS.to - LEANS.from) * Math.PI) / 180) / 0.8;
    expect(-RELIEF.low).toBeLessThanOrEqual(WALL);
    // Below this the shader's few steps close in on one place of the art, whatever the view's shape.
    expect((body + lean) * RELIEF.most).toBeLessThan(0.65);
    // Within its ring the figure takes all of the rise by its thickness, wherever its edge lies, and comes down toward the rim.
    const edge = (steepest * SIDE) / FULL_WIDTH;
    for (const rim of [0.05, 0.2, 0.5, 0.7, 0.82]) {
      const [high, low] = [WITHIN.high, WITHIN.rim].map((value) => value * Math.min(1, rim / WITHIN.wide)) as [number, number];
      for (let at = 0; at <= 1; at += 0.01) {
        const t = Math.max(0, (at - WITHIN.from) / (1 - WITHIN.from));
        const falls = ((high - low) * 6 * t * (1 - t)) / (1 - WITHIN.from) / rim;
        const rises = edge * (high + (low - high) * t * t * (3 - 2 * t) - RELIEF.low);
        // The two add up only where the figure is half its height or less, its edge being steepest there; on top of it only the first is left.
        expect(Math.max(0.5 * falls + rises, falls) * RELIEF.most, `${rim}, ${at}`).toBeLessThan(0.8);
      }
    }
  });
});

describe('the shadows of a token', () => {
  it('end within the square it is drawn in, however far the lamp', () => {
    for (const away of [0, 1, 3, 10, 100, 1000]) {
      const light = { sun: 0, lamps: [{ key: 'lamp', x: away, y: 0, share: 1, colour: [1, 1, 1] as const }] };
      const [{ height }] = thrownBy(light, [[away, 0, LAMP_HEIGHT + LAMP_RISE * away]], 'fine') as [{ height: number }];
      const highest = RELIEF.high - GROUND;
      expect((away * highest) / (height - RELIEF.high)).toBeLessThan(LAMP_REACH);
    }
  });
});

describe('the tight hull of a 3D token', () => {
  it('trims transparent margins and art outside the overflow arc', () => {
    const bits = new Uint32Array(Math.ceil((16 * 16) / 32));
    // Opaque pixels at the top (inside the upward overflow arc) and bottom (clipped off by the ring).
    for (const [x, y] of [[8, 1], [8, 14]]) {
      const i = y * 16 + x;
      bits[i >>> 5]! |= 1 << (i & 31);
    }
    const hull = tightHullOf({
      radius: 100,
      artBox: { x: -200, y: -200, width: 400, height: 400 },
      artMask: { width: 16, height: 16, bits },
      backBox: null,
      ring: { box: { x: -105, y: -105, width: 210, height: 210 }, clear: true },
      clip: { radius: 95 },
      over: { at: 0, width: 90, painted: false },
    });
    expect(hull.box.y).toBeLessThan(-150);
    expect(hull.box.y + hull.box.height).toBeCloseTo(105, 0);
    expect(hull.box.width).toBeCloseTo(210, 0);
  });

  it('cuts an unexpanded inner opening out of the map-shadow annulus when it fits strictly inside the hull', () => {
    const hull = tightHullOf({
      radius: 100,
      artBox: { x: -100, y: -100, width: 200, height: 200 },
      artMask: null,
      backBox: null,
      ring: { box: { x: -105, y: -105, width: 210, height: 210 }, clear: true },
      clip: { radius: 95 },
      over: null,
    });
    const ring = annulusOf(hull, 75);
    const outerVerts = hull.positions.length / 2;
    expect(ring.positions.length).toBe(outerVerts * 4);
    expect(ring.indices.length).toBe(outerVerts * 6);
    for (let i = 0; i < outerVerts; i++) {
      expect(ring.uvs[(outerVerts + i) * 2]).toBe(-1);
      expect(Math.hypot(ring.positions[(outerVerts + i) * 2]!, ring.positions[(outerVerts + i) * 2 + 1]!)).toBeCloseTo(75, 4);
    }
    const solid = annulusOf(hull, 110);
    expect(solid.positions.length).toBe(hull.positions.length);
  });
});
