import { describe, expect, it } from 'vitest';
import { movedArc, steppedArc } from '../../../src/app/ringPanel/OverArcHandles';
import { arcCut, arcOf, arcShades, overArc, SOFT_END, toward, type ArcShade, type OverArc, type Polygon } from '../../../src/app/tokenLooks/overArc';
import { readTokenLook } from '../../../src/app/tokenLooks/readLook';

/** Whether a point lies in a slice, by its direction alone. */
const inSlice = ({ at, width }: OverArc, x: number, y: number): boolean => {
  const direction = (Math.atan2(x, -y) * 180) / Math.PI;
  return Math.abs((((direction - at + 180) % 360) + 360) % 360 - 180) <= width / 2;
};
const holds = (polygon: Polygon, x: number, y: number): boolean => {
  let side = 0;
  for (let i = 0; i < polygon.length; i += 2) {
    const j = (i + 2) % polygon.length;
    const cross = (polygon[j]! - polygon[i]!) * (y - polygon[i + 1]!) - (polygon[j + 1]! - polygon[i + 1]!) * (x - polygon[i]!);
    if (cross !== 0 && side !== 0 && Math.sign(cross) !== side) return false;
    if (cross !== 0) side = Math.sign(cross);
  }
  return true;
};

/** How much of the art a cut lets through at a point: nothing within the ring's inner edge, less toward its ends. */
const strengthAt = (shades: readonly ArcShade[], x: number, y: number): number =>
  shades.reduce((all, { alpha, pieces }) => all + (pieces.some((piece) => holds(piece, x, y)) ? alpha : 0), 0);

describe('where the art comes over the ring', () => {
  const box = { x: -60, y: -90, width: 140, height: 200 };
  const OPENING = 30;

  it('keeps eraser strokes attached to the art as the slice turns, widens and is read back', () => {
    const erasures = [[518, 220, -4100], [300, 70, -1200, 675, -4050]];
    const arc = arcOf(readTokenLook({ over: { at: 360, width: 90, erasures } })?.over)!;
    expect(steppedArc(movedArc(arc, 'turn', 20), 'end', 10)).toEqual({ at: 25, width: 100, erasures });
    for (const bad of [[[0, 1, 2]], [[25, 2]], [[12, 0, '5']], [[1, -10001, 0]], [Array(8193).fill(1)]]) {
      expect(readTokenLook({ ring: null, over: { at: 0, width: 90, erasures: bad } })).toEqual({ ring: null });
    }
  });

  it.each([[0, 180], [135, 90], [300, 20], [200, 340], [45, 250]])('lets the art out just toward %i°, %i° wide, from the ring on', (at, width) => {
    const arc = overArc(at, width);
    const shades = arcShades(arcCut(arc, OPENING), box);
    for (let x = box.x + 2.3; x < box.x + box.width; x += 9.7) {
      for (let y = box.y + 1.9; y < box.y + box.height; y += 8.3) {
        const radius = Math.hypot(x, y);
        const wanted = radius < OPENING * 0.84 || !inSlice(arc, x, y) ? 0 : radius > OPENING * 0.95 && inSlice({ at, width: width - 2 * SOFT_END }, x, y) ? 1 : null;
        const strength = strengthAt(shades, x, y);
        if (wanted === null) expect(strength).toBeLessThanOrEqual(1);
        else expect(strength, `${x}, ${y}`).toBe(wanted);
      }
    }
  });

  it('comes in little by little at its ends and at the ring, no two shades over each other', () => {
    const shades = arcShades(arcCut(overArc(0, 120), OPENING), box);
    const across = Array.from({ length: 40 }, (_, step) => {
      const [x, y] = [-1, 1].map((side) => side * 50 * (side < 0 ? Math.sin(((60 - step * 0.25) * Math.PI) / 180) : -Math.cos(((60 - step * 0.25) * Math.PI) / 180))) as [number, number];
      return strengthAt(shades, x, y);
    });
    for (let i = 1; i < across.length; i++) expect(across[i]! - across[i - 1]!).toBeLessThan(0.25);
    for (let i = 1; i < across.length; i++) expect(across[i]!).toBeGreaterThanOrEqual(across[i - 1]!);
    expect([across[0]! < 0.2, across.at(-1)]).toEqual([true, 1]);
  });

  it('lets the art out all the way round without a seam where the ends met', () => {
    const shades = arcShades(arcCut(overArc(30, 360), OPENING), { x: -90, y: -90, width: 180, height: 180 });
    for (let degrees = 0.37; degrees < 360; degrees += 0.73) {
      const [x, y] = toward(degrees);
      expect(strengthAt(shades, x * 60, y * 60), `${degrees}°`).toBe(1);
      expect(strengthAt(shades, x * OPENING * 0.8, y * OPENING * 0.8)).toBe(0);
    }
  });

  it('holds nothing of art that lies on the other side', () => {
    expect(arcShades(arcCut(overArc(180, 90), OPENING), { x: -10, y: -80, width: 20, height: 30 })).toEqual([]);
  });

  it('is read from a stored look: the upper half as "top" was, and none from a mask or what makes no slice', () => {
    expect(arcOf('top')).toEqual({ at: 0, width: 180 });
    expect(arcOf({ at: 370, width: 500 })).toEqual({ at: 10, width: 360 });
    expect(arcOf({ at: 0, width: 345 })).toEqual({ at: 0, width: 340 });
    expect(arcOf({ mask: 'a.webp' })).toBeNull();
    expect(arcOf(null)).toBeNull();
    expect(readTokenLook({ ring: null, over: { at: 90, width: 60 } })).toEqual({ ring: null, over: { at: 90, width: 60 } });
    expect(readTokenLook({ ring: null, over: { at: 'left', width: 60 } })).toEqual({ ring: null });
  });
});

describe('the handles', () => {
  const arc = overArc(90, 100);
  const ends = ({ at, width }: OverArc): number[] => [at - width / 2, at + width / 2];

  it('widen the arc at the end that is dragged and leave the other where it is', () => {
    expect(ends(movedArc(arc, 'end', 30))).toEqual([40, 170]);
    expect(ends(movedArc(arc, 'start', -30))).toEqual([10, 140]);
    expect(ends(movedArc(arc, 'start', 30))).toEqual([70, 140]);
  });

  it('turn all of it by the one in the middle, once around too', () => {
    expect(movedArc(arc, 'turn', 45)).toEqual({ at: 135, width: 100 });
    expect(movedArc(arc, 'turn', 300)).toEqual({ at: 30, width: 100 });
  });

  it('close the arc where its ends are drawn together, and open it again from there', () => {
    expect(movedArc(arc, 'end', 245).width).toBe(340);
    expect(ends(movedArc(arc, 'end', 245))[0]).toBe(40);
    const full = movedArc(arc, 'end', 999);
    expect(full.width).toBe(360);
    expect(movedArc(full, 'end', -5)).toEqual(full);
    expect(movedArc(full, 'end', -100).width).toBe(260);
    expect(movedArc(full, 'start', 100).width).toBe(260);
    expect(movedArc(full, 'turn', 90)).toEqual({ at: (full.at + 90) % 360, width: 360 });
  });

  it('close and open it by single key presses too, from either end', () => {
    for (const [handle, wider] of [['end', 5], ['start', -5]] as const) {
      let stepped = overArc(0, 330);
      const widths = Array.from({ length: 4 }, () => (stepped = steppedArc(stepped, handle, wider)).width);
      expect(widths).toEqual([335, 340, 360, 360]);
      expect(steppedArc(stepped, handle, -wider).width).toBe(340);
      expect(steppedArc(steppedArc(stepped, handle, -wider), handle, -wider).width).toBe(335);
    }
  });

  it('stop at the narrowest, the other end still in its place', () => {
    expect(ends(movedArc(arc, 'end', -999))).toEqual([40, 60]);
  });
});
