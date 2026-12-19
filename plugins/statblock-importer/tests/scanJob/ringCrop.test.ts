import { describe, expect, it } from 'vitest';
import type { TokenRing } from '../../src/atlas/tokenRing';
import type { Rect } from '../../src/geometry/rect';
import { pagePart } from '../../src/scanJob/book/pictures';
import { artInToken, ringAroundSquare, ringCrop } from '../../src/scanJob/book/ringCrop';

/** A ring whose opening, a quarter of the picture's side in radius, sits above the picture's middle. */
const RING: TokenRing = { opening: { x: 0.5, y: 0.375, radius: 0.25 }, outer: { x: 0.5, y: 0.5, radius: 0.45 } };
const PAGE = { width: 600, height: 800 };

/** Where the circle framed in `framed` lies in a picture drawn from `picture`, in fractions of its side. */
function circleIn(framed: Rect, picture: Rect): { x: number; y: number; radius: number } {
  const side = picture[2] - picture[0];
  return { x: ((framed[0] + framed[2]) / 2 - picture[0]) / side, y: ((framed[1] + framed[3]) / 2 - picture[1]) / side, radius: (framed[2] - framed[0]) / 2 / side };
}

describe('a framed square drawn for Atlas\'s ring', () => {
  it('is grown so that its circle lands on the ring\'s opening', () => {
    const framed: Rect = [300, 80, 400, 180];
    const picture = ringCrop(framed, RING);

    expect(picture).toEqual([250, 55, 450, 255]);
    expect(circleIn(framed, picture)).toEqual(RING.opening);
  });

  it('reaches beyond the page near its edge, never shifted, and only its part on the page is drawn', () => {
    const framed: Rect = [10, 10, 74, 74];
    const picture = ringCrop(framed, RING);

    expect(picture).toEqual([-22, -6, 106, 122]);
    expect(circleIn(framed, picture)).toEqual(RING.opening);
    expect(pagePart(picture, PAGE, 2)).toEqual({ region: [0, 0, 106, 122], x: 44, y: 12 });
  });

  it('draws a square wholly on its page as it is, and none beyond it', () => {
    expect(pagePart([300, 80, 400, 180], PAGE, 2)).toEqual({ region: [300, 80, 400, 180], x: 0, y: 0 });
    expect(pagePart([550, 820, 650, 920], PAGE, 2)).toBeNull();
  });

  it('shows the ring\'s outer edge around the square, its band the margin the picture grew by', () => {
    expect(ringAroundSquare(RING)).toEqual({ x: 0.5, y: 0.75, radius: 0.9 });
  });
});

describe('a framed square\'s art in the box of its whole token', () => {
  it('is the ring\'s opening where the ring\'s outer edge is the box, above the middle as the ring sits', () => {
    const art = artInToken(RING);
    expect([art.left, art.top, art.side].map((each) => Number(each.toFixed(4)))).toEqual([0.2222, 0.0833, 0.5556]);
    // The art's circle against the ring's own: the same centre and radius as the opening has within the outer edge.
    expect((art.left + art.side / 2 - 0.5) * 2 * RING.outer.radius).toBeCloseTo(RING.opening.x - RING.outer.x, 9);
    expect((art.top + art.side / 2 - 0.5) * 2 * RING.outer.radius).toBeCloseTo(RING.opening.y - RING.outer.y, 9);
    expect(art.side * RING.outer.radius).toBeCloseTo(RING.opening.radius, 9);
  });

  it('is the whole box without a ring', () => {
    expect(artInToken(null)).toEqual({ left: 0, top: 0, side: 1 });
  });
});
