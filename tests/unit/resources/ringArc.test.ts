import { describe, expect, it } from 'vitest';
import { ARC, arcAngle, arcAt, arcPoint, ringArc } from '../../../src/app/pixi/token-renderer/resources/ringArc';

/** A medium token: its art reaches 31 units from its middle, its ring 35. */
const [ART, RING] = [31, 35];
const bars = [ringArc(0, RING, 57), ringArc(1, RING, 57)];

describe('the bars along a token\'s ring', () => {
  it('lie inside its outer edge, the first over the ring, and leave the art to within a few units', () => {
    const edges = bars.map(({ radius }) => [radius - ARC.groove / 2 - ARC.rim, radius + ARC.groove / 2 + ARC.rim] as const);
    expect(edges[0]![1]).toBeLessThanOrEqual(RING);
    expect(edges[0]![0]).toBeGreaterThan(ART - 2);
    expect(edges[1]![0]).toBeGreaterThan(ART - 6);
    // One beside the other, a rim between them
    expect(bars[0]!.radius - bars[1]!.radius).toBeCloseTo(ARC.groove + ARC.rim);
  });

  it('fill from left to right, their middle straight below the token', () => {
    const [arc] = bars;
    const [left, middle, right] = [0, 0.5, 1].map((share) => arcPoint(arc!, share));
    expect(left!.x).toBeLessThan(0);
    expect(right!.x).toBeCloseTo(-left!.x);
    expect(right!.y).toBeCloseTo(left!.y);
    expect(middle!.x).toBeCloseTo(0);
    expect(middle!.y).toBeCloseTo(arc!.radius);
  });

  it('keep clear of a condition badge at the lower left of the ring, on every size of token', () => {
    // The lowest badge stands 38 degrees below the horizontal at most, and is 13 degrees wide to either side of its middle
    const badge = Math.PI - Math.asin(0.62) + 0.02 - (13 * Math.PI) / 180;
    for (const reach of [20, RING, 97, 200]) expect(arcAngle(ringArc(0, reach, 57), 0)).toBeLessThan(badge);
  });

  it('are as long as a resting bar on a large token', () => {
    const { radius, sweep } = ringArc(0, 160, 112);
    expect(radius * sweep + ARC.groove).toBeCloseTo(112);
  });

  it('are each found where they lie, and none beside them', () => {
    bars.forEach((arc, i) => { for (const share of [0, 0.3, 1]) expect(arcAt(bars, arcPoint(arc, share))).toBe(i); });
    for (const point of [{ x: 0, y: 0 }, { x: 0, y: 20 }, { x: 0, y: 40 }, { x: 0, y: -bars[0]!.radius }, { x: bars[0]!.radius, y: 0 }]) expect(arcAt(bars, point)).toBe(-1);
  });
});
