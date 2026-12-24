import { describe, expect, it } from 'vitest';
import { movedArc } from '../../../src/app/ringPanel/OverArcHandles';
import { arcOf, arcOutline, arcPieces, overArc, type OverArc, type Polygon } from '../../../src/app/tokenLooks/overArc';
import { readTokenLook } from '../../../src/app/tokenLooks/readLook';

const area = (polygon: Polygon): number => {
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 2) {
    const j = (i + 2) % polygon.length;
    sum += polygon[i]! * polygon[j + 1]! - polygon[j]! * polygon[i + 1]!;
  }
  return Math.abs(sum) / 2;
};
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

describe('where the art comes over the ring', () => {
  const box = { x: -60, y: -90, width: 140, height: 200 };

  it.each([[0, 180], [135, 90], [300, 20], [200, 340], [45, 250]])('holds of the art just what lies toward %i°, %i° wide', (at, width) => {
    const arc = overArc(at, width);
    const pieces = arcPieces(arc, box);
    for (let x = box.x + 2.3; x < box.x + box.width; x += 9.7) {
      for (let y = box.y + 1.9; y < box.y + box.height; y += 8.3) expect(pieces.some((piece) => holds(piece, x, y)), `${x}, ${y}`).toBe(inSlice(arc, x, y));
    }
  });

  it('covers the art once: a slice and what it leaves make the whole', () => {
    const sum = (arc: OverArc): number => arcPieces(arc, box).reduce((all, piece) => all + area(piece), 0);
    expect(sum(overArc(70, 130)) + sum(overArc(250, 230))).toBeCloseTo(box.width * box.height, 4);
  });

  it('holds nothing of art that lies on the other side, and is one outline from the token\'s centre', () => {
    expect(arcPieces(overArc(180, 90), { x: -10, y: -80, width: 20, height: 30 })).toEqual([]);
    expect(arcOutline(overArc(0, 180), box).slice(0, 2)).toEqual([0, 0]);
  });

  it('is read from a stored look: the upper half as "top" was, and none from a mask or what makes no slice', () => {
    expect(arcOf('top')).toEqual({ at: 0, width: 180 });
    expect(arcOf({ at: 370, width: 500 })).toEqual({ at: 10, width: 340 });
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

  it('stop before the ends meet, the other end still in its place', () => {
    expect(ends(movedArc(arc, 'end', 999))[0]).toBe(40);
    expect(movedArc(arc, 'end', 999).width).toBe(340);
    expect(ends(movedArc(arc, 'end', -999))).toEqual([40, 60]);
  });
});
