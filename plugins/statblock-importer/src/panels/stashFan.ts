/**
 * Where the books of the panel stash stand. The stash is a heap of the stashed books' covers, the book stashed last
 * in front. At rest the books under it show at its edges, a little askew. Hovered, up to `PEEK_COUNT` of them pop up
 * behind it, fanned up and to the right, moved right where the view's edge would cut one. Open, every book stands in a
 * column going up from the heap's place, the front book lowest, and the books a column cannot hold start another to
 * its right.
 */

/** A book in the open column, at the covers' 5 to 7. */
export const CARD = { width: 120, height: 168 } as const;
/** The front book at rest: the heap's place, and the button that holds it while the column is closed. */
export const HEAP = { width: 84, height: (84 * CARD.height) / CARD.width } as const;
/** Every book is drawn at the column's size and scaled down to the heap's. */
export const HEAP_SCALE = HEAP.width / CARD.width;
/** Between the books of the open column while it has room. */
export const CARD_GAP = 8;

/** How the books under the front one lie at rest, as laid on each other by hand: their edges show a few pixels. */
const UNDER = [
  { x: 2.5, y: -3, rotate: 3.2 },
  { x: -1, y: -5, rotate: -2.6 },
  { x: 3.5, y: -6.5, rotate: 1.2 },
] as const;
/** The front book while hovered: it lifts a little. */
const LIFT = { y: -4, scale: 1.04 } as const;
/** A peeking book about as large as the front one. */
const PEEK_SCALE = HEAP_SCALE * 0.96;
/**
 * Where the peeking books stand by how many peek, the newest under the front one first and highest. They fan up and to
 * the right, away from the view's edge, each a little off the line, so the peek looks placed by hand. A third comes
 * out lower beside the front one and reaches no further right than the second: the heap stays one heap.
 */
const PEEK = [
  [{ x: 16, y: -46, rotate: 7 }],
  [{ x: -3, y: -54, rotate: -5 }, { x: 46, y: -36, rotate: 9 }],
  [{ x: -4, y: -58, rotate: -6 }, { x: 36, y: -56, rotate: 5 }, { x: 38, y: -4, rotate: 11 }],
] as const;
export const PEEK_COUNT = PEEK.length;

/** Snaps out at once on hover. */
export const PEEK_SPRING = { type: 'spring', stiffness: 700, damping: 34, restDelta: 0.001 } as const;
/** The column opening and closing, and a book slipping under one newly stashed. */
export const FAN_SPRING = { type: 'spring', stiffness: 320, damping: 26 } as const;

/** A book's place: its centre relative to the heap's centre, y growing downwards. */
export interface CardTarget {
  readonly x: number;
  readonly y: number;
  readonly rotate: number;
  readonly scale: number;
  readonly opacity: number;
}

export type StashState = 'closed' | 'peeking' | 'open';

/** How the open books are laid out: so many to a column, each `step` above the one under it. */
export interface ColumnLayout {
  readonly perColumn: number;
  readonly step: number;
}

/**
 * The open stash's columns. A column takes as many books as stand whole in `room` (from the heap's bottom up to where
 * a column must end), a book's height and a gap apart; the books it cannot take start the next column to its right.
 * Only where `across` (from the heap's left edge to where the columns must end) holds no further column do the books
 * of a column move closer and overlap, like a hand of cards.
 */
export function columnLayout(count: number, room: number, across: number): ColumnLayout {
  const whole = Math.max(1, Math.floor((room + CARD_GAP) / (CARD.height + CARD_GAP)));
  const columns = Math.max(1, Math.floor((across + CARD_GAP) / (CARD.width + CARD_GAP)));
  const perColumn = Math.max(whole, Math.ceil(count / columns));
  const step = perColumn <= whole ? CARD.height + CARD_GAP : Math.max(0, room - CARD.height) / Math.max(perColumn - 1, 1);
  return { perColumn, step };
}

/** Book `index` of the open stash: the first column's bottom-left corner on the heap's, each column filled from its foot. */
function columnTarget(index: number, { perColumn, step }: ColumnLayout): CardTarget {
  const column = Math.floor(index / perColumn);
  const row = index % perColumn;
  return { x: (CARD.width - HEAP.width) / 2 + column * (CARD.width + CARD_GAP), y: -(row * step + (CARD.height - HEAP.height) / 2), rotate: 0, scale: 1, opacity: 1 };
}

/** Book `index` (1 or more) under the front one at rest; those under the last that shows lie hidden beneath it. */
function underTarget(index: number): CardTarget {
  const lie = UNDER[Math.min(index, UNDER.length) - 1] ?? UNDER[0];
  return { ...lie, scale: HEAP_SCALE, opacity: index <= UNDER.length ? 1 : 0 };
}

/** Peeking book `index` of `peeking`, 0 the newest under the front one. */
function peekTarget(index: number, peeking: number): CardTarget {
  const place = PEEK[peeking - 1]?.[index] ?? { x: 0, y: 0, rotate: 0 };
  return { ...place, scale: PEEK_SCALE, opacity: 1 };
}

/** How far a book's turned box reaches left of its centre. */
export function leftReach({ rotate, scale }: Pick<CardTarget, 'rotate' | 'scale'>): number {
  const turned = (rotate * Math.PI) / 180;
  return (CARD.width * scale * Math.abs(Math.cos(turned)) + CARD.height * scale * Math.abs(Math.sin(turned))) / 2;
}

/** How far right `targets` move so that none leaves the view, the heap standing `edge` from its left edge. */
function inViewShift(targets: readonly CardTarget[], edge: number): number {
  const lefts = targets.map((target) => HEAP.width / 2 + target.x - leftReach(target));
  return Math.max(0, -edge - Math.min(...lefts));
}

/** The books under the front one in a closed or peeking stash, moved right together where the view's edge would cut one. */
function behindTargets(count: number, state: Exclude<StashState, 'open'>, edge: number): CardTarget[] {
  const peeking = Math.min(count - 1, PEEK_COUNT);
  const targets = Array.from({ length: count - 1 }, (_, under) => {
    if (state === 'peeking' && under < peeking) return peekTarget(under, peeking);
    return underTarget(under + 1);
  });
  const shift = inViewShift(targets, edge);
  return targets.map((target) => ({ ...target, x: target.x + shift }));
}

/** The books of a stash of `count` in `state`, front first. */
export function stashTargets(count: number, state: StashState, room: number, edge: number, across: number): CardTarget[] {
  if (state === 'open') {
    const layout = columnLayout(count, room, across);
    return Array.from({ length: count }, (_, index) => columnTarget(index, layout));
  }
  const front = state === 'peeking'
    ? { x: 0, y: LIFT.y, rotate: 0, scale: HEAP_SCALE * LIFT.scale, opacity: 1 }
    : { x: 0, y: 0, rotate: 0, scale: HEAP_SCALE, opacity: 1 };
  return [front, ...behindTargets(count, state, edge)];
}

/**
 * Where book `index` of `count` (0 the front one, stashed last) stands in `state`, with `room` from the heap's bottom
 * up to where an open column must end, the heap `edge` from the view's left edge, and `across` from the heap's left
 * edge to where the open columns must end.
 */
export function cardTarget(index: number, count: number, state: StashState, room: number, edge: number, across: number): CardTarget {
  return stashTargets(count, state, room, edge, across)[index] ?? underTarget(UNDER.length + 1);
}
