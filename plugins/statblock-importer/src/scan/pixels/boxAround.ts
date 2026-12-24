import type { Anchor } from '../anchors';
import { areaOf, sharedArea } from '../rects';
import type { EdgeRun, PageEdges, Rect } from '../scanTypes';

/**
 * Finding a statblock's printed box from a point inside it. All distances are pixels of the raster
 * the edges were found in, which is 1100 pixels wide for a whole page.
 */

/** A statblock's box, with the anchor it was found from. */
export interface FoundBox extends Rect {
  readonly kind: 'box';
  readonly anchorY: number;
  /** Whether a line was found for the top and for the bottom; without one the sides' own ends stand in. */
  readonly borders: readonly [boolean, boolean];
}

/** A box of a page: a statblock's, found from an anchor, or a frame no anchor claimed, in which one may run on. */
export interface PageBox extends FoundBox {
  readonly continuation: boolean;
}

/** No box: the anchor has no side to its left, or none to its right. */
export interface BoxMiss {
  readonly kind: 'miss';
  readonly why: 'no-left' | 'no-right';
}

const MIN_SIDE_LENGTH = 100;
/** A side may end this far before the anchor's height and still count as passing it. */
const SIDE_REACH = 30;
/** The anchor is the left end of a text line, which stands at most this far inside the box's left side. */
const LEFT_INSET = 45;
const LEFT_SLACK = 3;
/** The right side is sought beyond the anchor's own line. */
const MIN_RIGHT_DISTANCE = 150;
/** A line across the box covers at least this share of its width. */
const ACROSS_SHARE = 0.6;
/** Where the sides are looked for beyond a horizontal line: from 5 to 22 pixels past it. */
const BEYOND_NEAR = 5;
const BEYOND_FAR = 22;
/** Widths are told apart in classes this wide; a usual width has at least four boxes and 8 % of all in its class. */
const WIDTH_CLASS = 12;
const MIN_BOXES_OF_A_WIDTH = 4;
const MIN_SHARE_OF_A_WIDTH = 0.08;
/** A box has a usual width when it is within 4 % of one. */
const USUAL_WIDTH_SLACK = 0.04;
/** A frame without an anchor has a side at least this long, and is as wide, within 6 %, as a statblock of its page. */
const MIN_FRAME_SIDE = 150;
const FRAME_WIDTH_SLACK = 0.06;

function lengthOf(run: EdgeRun): number {
  return run.y1 - run.y0;
}

/** The widths statblock boxes usually have, from the widths met so far: the centres of the well-filled classes. */
export function usualWidths(widths: readonly number[]): number[] {
  const classes = new Map<number, number[]>();
  for (const width of widths) {
    const key = Math.round(width / WIDTH_CLASS);
    classes.set(key, [...(classes.get(key) ?? []), width]);
  }
  return [...classes.values()]
    .filter((members) => members.length >= Math.max(MIN_BOXES_OF_A_WIDTH, widths.length * MIN_SHARE_OF_A_WIDTH))
    .flatMap((members) => {
      const middle = members.sort((a, b) => a - b)[members.length >> 1];
      return middle === undefined ? [] : [middle];
    });
}

/**
 * The box around an anchor point: its sides are the vertical runs nearest to the left and right of
 * the anchor that pass its height; its top and bottom are the first horizontal lines across it
 * beyond which the sides do not go on (a rule inside the box has the sides passing it, the border
 * has the corner). Where the nearest run to the right makes a width no statblock of the book has
 * and a later run makes a usual one, that later run is the side: art over a box draws edges of its own.
 */
export function boxAround(x: number, y: number, edges: PageEdges, usual: readonly number[] = []): FoundBox | BoxMiss {
  const passing = edges.vertical.filter((run) => lengthOf(run) >= MIN_SIDE_LENGTH && y >= run.y0 - SIDE_REACH && y <= run.y1 + SIDE_REACH);
  const lefts = passing.filter((run) => run.x1 >= x - LEFT_INSET && run.x0 <= x + LEFT_SLACK);
  if (!lefts.length) return { kind: 'miss', why: 'no-left' };
  const left = Math.max(...lefts.map((run) => run.x0));
  const rights = passing.filter((run) => run.x0 > x + MIN_RIGHT_DISTANCE);
  if (!rights.length) return { kind: 'miss', why: 'no-right' };
  const isUsual = (side: number): boolean => usual.some((width) => Math.abs(width - (side - left)) < width * USUAL_WIDTH_SLACK);
  const nearest = Math.min(...rights.map((run) => run.x0));
  const usualSides = rights.map((run) => run.x0).filter(isUsual);
  const right = !usual.length || isUsual(nearest) || !usualSides.length ? nearest : Math.min(...usualSides);
  const width = right - left;
  const levels = [...new Set(edges.horizontal.filter((run) => Math.min(run.x1, right) - Math.max(run.x0, left) >= ACROSS_SHARE * width).map((run) => run.y0))].sort((a, b) => a - b);
  // a side further from the anchor may lean a little: a scan is seldom square to the page
  const sideIn = (side: number, y0: number, y1: number): boolean => edges.vertical.some((run) => Math.abs(run.x0 - side) <= 5 + 0.006 * Math.abs(y0 - y)
    && Math.min(run.y1, y1) - Math.max(run.y0, y0) >= 0.5 * (y1 - y0));
  const goesOn = (y0: number, y1: number): boolean => sideIn(left, y0, y1) || sideIn(right, y0, y1);
  const top = levels.filter((level) => level < y).reverse().find((level) => !goesOn(level - BEYOND_FAR, level - BEYOND_NEAR));
  const bottom = levels.filter((level) => level > y).find((level) => !goesOn(level + BEYOND_NEAR, level + BEYOND_FAR));
  const rightSide = rights.filter((run) => run.x0 <= right + 6);
  const sideTop = Math.max(Math.min(...lefts.map((run) => run.y0)), Math.min(...rightSide.map((run) => run.y0)));
  const sideBottom = Math.min(Math.max(...lefts.map((run) => run.y1)), Math.max(...rightSide.map((run) => run.y1)));
  return { kind: 'box', x0: left, x1: right, y0: top ?? sideTop, y1: bottom ?? sideBottom, anchorY: y, borders: [top !== undefined, bottom !== undefined] };
}

/**
 * The boxes around a page's anchors, each once: an anchor inside a box already found asks for no
 * new one, and a box that shares more than half of the smaller with one already found is the same.
 */
function anchoredBoxes(anchors: readonly Anchor[], edges: PageEdges, usual: readonly number[]): FoundBox[] {
  const out: FoundBox[] = [];
  for (const { x, y } of anchors) {
    if (out.some((box) => x >= box.x0 - 6 && x <= box.x1 && y >= box.y0 && y <= box.y1)) continue;
    const found = boxAround(x, y, edges, usual);
    if (found.kind === 'miss') continue;
    if (out.some((box) => sharedArea(box, found) > 0.5 * Math.min(areaOf(box), areaOf(found)))) continue;
    out.push(found);
  }
  return out;
}

/**
 * A statblock may run on in a second frame without name or armour class: the frames, closed at top
 * and bottom, that are as wide as the page's statblocks and touch no box already found. They are
 * sought from the page's long vertical runs, the longest first.
 */
function unclaimedFrames(claimed: readonly FoundBox[], edges: PageEdges, usual: readonly number[]): FoundBox[] {
  const widths = claimed.map((box) => box.x1 - box.x0);
  if (!widths.length) return [];
  const frames: FoundBox[] = [];
  const isInside = (x: number, y: number): boolean => [...claimed, ...frames].some((box) => x >= box.x0 - 8 && x <= box.x1 + 8 && y >= box.y0 - 8 && y <= box.y1 + 8);
  const sides = edges.vertical.filter((run) => lengthOf(run) >= MIN_FRAME_SIDE).sort((a, b) => lengthOf(b) - lengthOf(a));
  for (const side of sides) {
    const x = side.x0 + 18;
    const y = (side.y0 + side.y1) / 2;
    if (isInside(x, y) || isInside(side.x0 - 12, y)) continue;
    const found = boxAround(x, y, edges, usual);
    if (found.kind === 'miss' || !found.borders[0] || !found.borders[1]) continue;
    if (!widths.some((width) => Math.abs(width - (found.x1 - found.x0)) < width * FRAME_WIDTH_SLACK)) continue;
    if ([...claimed, ...frames].some((box) => sharedArea(box, found) > 0)) continue;
    frames.push(found);
  }
  return frames;
}

/**
 * The boxes of a page: one around each of its anchors, then the frames no anchor claimed.
 *
 * @param usual the widths the book's statblock boxes usually have, if known
 */
export function boxesAround(anchors: readonly Anchor[], edges: PageEdges, usual: readonly number[] = []): PageBox[] {
  const claimed = anchoredBoxes(anchors, edges, usual);
  return [
    ...claimed.map((box) => ({ ...box, continuation: false })),
    ...unclaimedFrames(claimed, edges, usual).map((box) => ({ ...box, continuation: true })),
  ];
}

/** A page's boxes in reading order: those in the left half of a page `pageWidth` wide before those in the right, each half top to bottom. */
export function inReadingOrder(boxes: readonly PageBox[], pageWidth: number): PageBox[] {
  const inRightHalf = (box: Rect): number => (box.x0 > pageWidth / 2 ? 1 : 0);
  return [...boxes].sort((a, b) => inRightHalf(a) - inRightHalf(b) || a.y0 - b.y0);
}
