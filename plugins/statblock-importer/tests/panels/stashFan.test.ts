import { describe, expect, it } from 'vitest';
import { CARD, CARD_GAP, HEAP, HEAP_SCALE, PEEK_COUNT, cardTarget, columnLayout, type CardTarget, type StashState } from '../../src/panels/stashFan';

/** The heap's spacing from the view's left and top edges (`--asi-stash-edge`, the stylesheet's `$spacing-s`). */
const EDGE = 8;
/** Online play's button and its inset at the view's bottom left (`--atlas-overlay-corner-room`). */
const CORNER_ROOM = 58;

/** A view `height` high, the heap standing as the stylesheet places it. */
function view(height: number): { heapBottom: number; room: number } {
  const heapBottom = height - EDGE - CORNER_ROOM;
  return { heapBottom, room: heapBottom - EDGE };
}

/** A book's turned box in the view, from its target. */
function box(target: CardTarget, heapBottom: number): { left: number; top: number; right: number; bottom: number } {
  const turned = (target.rotate * Math.PI) / 180;
  const [width, height] = [CARD.width * target.scale, CARD.height * target.scale];
  const halfX = (width * Math.abs(Math.cos(turned)) + height * Math.abs(Math.sin(turned))) / 2;
  const halfY = (width * Math.abs(Math.sin(turned)) + height * Math.abs(Math.cos(turned))) / 2;
  const [x, y] = [EDGE + HEAP.width / 2 + target.x, heapBottom - HEAP.height / 2 + target.y];
  return { left: x - halfX, top: y - halfY, right: x + halfX, bottom: y + halfY };
}

/** From the heap's left edge to where the open columns must end, in a view 1200 px wide. */
const ACROSS = 1200 - 2 * EDGE;

const targets = (count: number, state: StashState, room: number, across = ACROSS): CardTarget[] =>
  Array.from({ length: count }, (_, index) => cardTarget(index, count, state, room, EDGE, across));

describe('the stash\'s books', () => {
  it('stand at the covers\' 5 to 7: the front one 84 px wide at rest, 120 px in the open column', () => {
    expect([HEAP.width, HEAP.height / HEAP.width]).toEqual([84, 7 / 5]);
    expect([CARD.width, CARD.height / CARD.width]).toEqual([120, 7 / 5]);
  });

  it('lie as one book where one is stashed: the front one on the heap\'s place, at the heap\'s size', () => {
    const [front] = targets(1, 'closed', 400);
    expect(front).toEqual({ x: 0, y: 0, rotate: 0, scale: HEAP_SCALE, opacity: 1 });
    expect(box(front!, 500)).toEqual({ left: EDGE, top: 500 - HEAP.height, right: EDGE + HEAP.width, bottom: 500 });
  });

  it('lie as a heap at rest: the books under the front one show at its edges by a few pixels, each askew its own way', () => {
    const [front, ...under] = targets(5, 'closed', 400);
    expect(front).toMatchObject({ x: 0, y: 0, rotate: 0, scale: HEAP_SCALE });
    const shown = under.filter((book) => book.opacity === 1);
    expect(shown).toHaveLength(3);
    for (const book of shown) {
      expect(book.scale).toBe(HEAP_SCALE);
      expect(Math.hypot(book.x, book.y)).toBeLessThan(8);
      expect(Math.abs(book.rotate)).toBeGreaterThan(0.5);
      expect(Math.abs(book.rotate)).toBeLessThan(5);
    }
    expect(new Set(shown.map((book) => book.rotate)).size).toBe(3);
    expect(shown.some((book) => book.rotate < 0) && shown.some((book) => book.rotate > 0)).toBe(true);
  });

  it('pop up behind the front one on hover as one heap: two above it, a third lower beside it and no further right, while the front one lifts a little', () => {
    const { heapBottom } = view(600);
    const [front, ...peeking] = targets(5, 'peeking', 400);
    expect(front!.y).toBeLessThan(0);
    expect(front!.y).toBeGreaterThan(-8);
    expect(front!.scale).toBeGreaterThan(HEAP_SCALE);
    const up = peeking.slice(0, PEEK_COUNT);
    expect(up).toHaveLength(3);
    const [frontBox, first, second, third] = [front!, ...up].map((book) => box(book, heapBottom));
    // The two under the front one rise above it, the newest highest, their covers apart.
    for (const above of [first!, second!]) expect(above.top).toBeLessThan(frontBox!.top - 10);
    expect(first!.top).toBeLessThan(second!.top);
    expect(up[1]!.x - up[0]!.x).toBeGreaterThan(30);
    // The third comes out lower, beside the front one where its cover shows, and does not lead the heap off to the right.
    expect(third!.top).toBeGreaterThan(second!.top + 30);
    expect(third!.right).toBeGreaterThan(frontBox!.right + 30);
    expect(third!.right).toBeLessThan(second!.right + 10);
    expect(third!.bottom).toBeLessThan(frontBox!.bottom + 6);
    expect(peeking.slice(PEEK_COUNT).every((book) => book.opacity === 0)).toBe(true);
  });

  it('pop up behind the front one with two stashed as well', () => {
    const [front, book] = targets(2, 'peeking', 400);
    expect(box(book!, 500).top).toBeLessThan(box(front!, 500).top - 20);
  });

  it('stand in a column when open, the front one lowest on the heap\'s place and the others above it in order, a book\'s height and a gap apart', () => {
    const { heapBottom } = view(2000);
    const column = targets(4, 'open', view(2000).room).map((book) => box(book, heapBottom));
    expect(column[0]).toEqual({ left: EDGE, top: heapBottom - CARD.height, right: EDGE + CARD.width, bottom: heapBottom });
    column.forEach((book, index) => {
      expect(book.left).toBeCloseTo(EDGE);
      expect(book.bottom).toBeCloseTo(heapBottom - index * (CARD.height + CARD_GAP));
    });
    expect(targets(4, 'open', 2000).every((book) => book.rotate === 0 && book.scale === 1)).toBe(true);
  });

  it('start another column to the right once a column holds no further book whole, each filled from its foot', () => {
    // 526 px above the heap's foot hold three books and their gaps (3 × 168 + 2 × 8 = 520), not four.
    const { heapBottom, room } = view(600);
    expect(room).toBe(526);
    const books = targets(8, 'open', room).map((book) => box(book, heapBottom));
    const column = (left: number): number => Math.round((left - EDGE) / (CARD.width + CARD_GAP));
    expect(books.map((book) => column(book.left))).toEqual([0, 0, 0, 1, 1, 1, 2, 2]);
    books.forEach((book, index) => {
      expect(book.left).toBeCloseTo(EDGE + column(book.left) * (CARD.width + CARD_GAP));
      expect(book.bottom).toBeCloseTo(heapBottom - (index % 3) * (CARD.height + CARD_GAP));
      expect(book.top).toBeGreaterThanOrEqual(EDGE - 0.001);
    });
    // No book lies over another.
    books.forEach((book, index) => books.slice(index + 1).forEach((other) => {
      expect(book.right <= other.left + 0.001 || other.right <= book.left + 0.001 || book.bottom <= other.top + 0.001 || other.bottom <= book.top + 0.001).toBe(true);
    }));
  });

  it('move closer, like a hand of cards, only where the view is too narrow for another column', () => {
    expect(columnLayout(8, 526, ACROSS)).toEqual({ perColumn: 3, step: CARD.height + CARD_GAP });
    expect(columnLayout(2, 1000, ACROSS)).toEqual({ perColumn: 5, step: CARD.height + CARD_GAP });
    // Room across for two columns (2 × 120 + 8 = 248): eight books make two columns of four, 526 px high.
    const narrow = columnLayout(8, 526, 250);
    expect(narrow.perColumn).toBe(4);
    expect(narrow.step).toBeCloseTo((526 - CARD.height) / 3);
    const { heapBottom, room } = view(600);
    const books = targets(8, 'open', room, 250).map((book) => box(book, heapBottom));
    expect(Math.max(...books.map((book) => book.right))).toBeLessThanOrEqual(EDGE + 250);
    expect(Math.min(...books.map((book) => book.top))).toBeGreaterThanOrEqual(EDGE - 0.001);
    // A view too low for one whole book still shows every book, in the room it has.
    expect(columnLayout(3, 100, 130).perColumn).toBe(3);
  });

  it('never leave the view at its left or its top, also peeking and open with eight in a view 600 px high', () => {
    const { heapBottom, room } = view(600);
    for (const count of [1, 3, 8]) {
      for (const state of ['closed', 'peeking', 'open'] as const) {
        const boxes = targets(count, state, room).filter((book) => book.opacity > 0).map((book) => box(book, heapBottom));
        expect(Math.min(...boxes.map((book) => book.left)), `${count} ${state}`).toBeGreaterThanOrEqual(0);
        expect(Math.min(...boxes.map((book) => book.top)), `${count} ${state}`).toBeGreaterThanOrEqual(state === 'open' ? EDGE - 0.001 : 0);
      }
    }
  });
});
