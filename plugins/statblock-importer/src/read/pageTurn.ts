import { viewSlots, type PageLayout, type Paging } from './spreads';

/**
 * Whether a change of the open view is a page turn, and what the turning leaf shows: the view moved by one, page by
 * page, in the same layout and pairing of the same book. A jump, a change of layout or pairing and another book are no
 * turn. Pure.
 */

/** Where a book's pages stand at one moment, as far as a turn tells from it. */
export interface TurnView extends Paging {
  /** The book's document: another one is no turn. */
  readonly book: object;
  readonly pageCount: number;
  readonly view: number;
  readonly zoom: number;
  readonly moved: 'step' | 'jump';
}

/** A slot of the open view: the spread's left or right one, or the page alone. */
export type TurnSlot = 'left' | 'right' | 'single';

export interface PageTurn {
  /** 1 forward, -1 back. */
  readonly direction: 1 | -1;
  readonly layout: PageLayout;
  /** The page on the leaf's face up as it starts; `null`: plain paper. */
  readonly front: number | null;
  /** The page on the leaf's face up once it lies down; `null`: plain paper. */
  readonly back: number | null;
  /** The page of the new view the leaf uncovers as it lifts; `null`: none. */
  readonly reveals: number | null;
  /** The page of the view before that lies still where the leaf lies down, until the leaf covers it; `null`: none. */
  readonly under: number | null;
  /** The slot the leaf lies down on; `null`: it leaves the view (one page, forward). */
  readonly lands: TurnSlot | null;
  /** The book is zoomed in: the pages turn, and no leaf is drawn. */
  readonly zoomed: boolean;
}

/** The turn from `before` to `after`, or `null` where the change is no turn. */
export function pageTurnOf(before: TurnView, after: TurnView): PageTurn | null {
  if (after.moved !== 'step' || before.book !== after.book || before.pageCount !== after.pageCount) return null;
  // A change of pairing moves the view by one for half the pages while `moved` still tells of the turn before.
  if (before.layout !== after.layout || before.firstPagePaired !== after.firstPagePaired) return null;
  const step = after.view - before.view;
  if (step !== 1 && step !== -1) return null;
  const old = viewSlots(before.view, before.pageCount, before);
  const next = viewSlots(after.view, after.pageCount, after);
  const zoomed = before.zoom !== 1 || after.zoom !== 1;
  const [oldLeft = null, oldRight = null] = old;
  const [newLeft = null, newRight = null] = next;
  if (after.layout === 'single') {
    return step === 1
      ? { direction: 1, layout: 'single', front: oldLeft, back: null, reveals: newLeft, under: null, lands: null, zoomed }
      : { direction: -1, layout: 'single', front: null, back: newLeft, reveals: null, under: oldLeft, lands: 'single', zoomed };
  }
  return step === 1
    ? { direction: 1, layout: 'spread', front: oldRight, back: newLeft, reveals: newRight, under: oldLeft, lands: 'left', zoomed }
    : { direction: -1, layout: 'spread', front: oldLeft, back: newRight, reveals: newLeft, under: oldRight, lands: 'right', zoomed };
}

/** Turns closer together than this come from a held key: the first draws its leaf, the rest turn at once. */
export const HELD_TURN_MS = 150;

/** What else decides whether a turn draws its leaf. */
export interface LeafConditions {
  /** The page turn animation is switched on. */
  readonly enabled: boolean;
  readonly reducedMotion: boolean;
  /** Milliseconds since the turn before. */
  readonly sinceLast: number;
}

/** Whether `turn` draws a turning leaf, or the pages change at once. */
export function drawsLeaf(turn: PageTurn, conditions: LeafConditions): boolean {
  return conditions.enabled && !conditions.reducedMotion && !turn.zoomed && conditions.sinceLast >= HELD_TURN_MS;
}

/** A turn's sound plays at most this often. */
export const SOUND_GAP_MS = 120;

/** Whether a turn at `now` plays its sound, the last one having played at `last` (ms). */
export function soundDue(last: number, now: number): boolean {
  return now - last >= SOUND_GAP_MS;
}
