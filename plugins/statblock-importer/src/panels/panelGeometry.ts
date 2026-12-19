/** A floating panel's box, in pixels of the layer it stands in (its padding box, origin top left). */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The layer's size: what a floating panel stays inside. */
export interface Frame {
  readonly width: number;
  readonly height: number;
}

/** The smallest a floating panel gets; a layer smaller than that holds it at the layer's size. */
export const MIN_PANEL: Frame = { width: 480, height: 360 };

/** How far a panel opened on the box of another moves down and right. */
export const CASCADE_STEP = 24;

/** The box of a first ever open: centred, about 60 % of the layer's width and 80 % of its height. */
const FIRST_SHARE = { width: 0.6, height: 0.8 };

/** Which edges of a panel a resize moves: one side, or a corner of two. */
export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const RESIZE_EDGES: readonly ResizeEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** A layer that is not laid out (a tab behind another, a test) has no size, and constrains nothing. */
const laidOut = (frame: Frame): boolean => frame.width > 0 && frame.height > 0;

/** `rect` made at least the minimum and moved and shrunk into `frame`. */
export function clampRect(rect: Rect, frame: Frame): Rect {
  if (!laidOut(frame)) return rect;
  const width = Math.min(Math.max(rect.width, MIN_PANEL.width), frame.width);
  const height = Math.min(Math.max(rect.height, MIN_PANEL.height), frame.height);
  return {
    x: Math.min(Math.max(rect.x, 0), frame.width - width),
    y: Math.min(Math.max(rect.y, 0), frame.height - height),
    width,
    height,
  };
}

/** Where a panel opens the first time ever. */
export function firstRect(frame: Frame): Rect {
  const width = Math.round(frame.width * FIRST_SHARE.width);
  const height = Math.round(frame.height * FIRST_SHARE.height);
  return clampRect({ x: Math.round((frame.width - width) / 2), y: Math.round((frame.height - height) / 2), width, height }, frame);
}

/** Boxes that stand on each other: from one corner, or around one middle. */
const sameBox = (a: Rect, b: Rect): boolean => (a.x === b.x && a.y === b.y) || (2 * a.x + a.width === 2 * b.x + b.width && 2 * a.y + a.height === 2 * b.y + b.height);

/**
 * `rect` stepped down and right while another panel's box (`taken`) stands where it would open, so a second panel
 * never hides exactly behind the first, nor around its middle as a panel of its page's shape does (`reshape`). Where a
 * step would leave the layer, the cascade starts again at its top left.
 */
export function cascadeRect(rect: Rect, taken: readonly Rect[], frame: Frame): Rect {
  let next = clampRect(rect, frame);
  for (let tries = 0; tries <= taken.length && taken.some((other) => sameBox(other, next)); tries++) {
    const stepped = { ...next, x: next.x + CASCADE_STEP, y: next.y + CASCADE_STEP };
    const fits = !laidOut(frame) || (stepped.x + stepped.width <= frame.width && stepped.y + stepped.height <= frame.height);
    next = clampRect(fits ? stepped : { ...next, x: 0, y: 0 }, frame);
  }
  return next;
}

/** `start` moved by the pointer's travel, kept inside `frame`. */
export function moveRect(start: Rect, dx: number, dy: number, frame: Frame): Rect {
  return clampRect({ ...start, x: start.x + dx, y: start.y + dy }, frame);
}

/** One axis of a resize: the edge at `from` moves with the pointer, the other stays, no closer than `min`, inside 0 to `limit`. */
function resizeAxis(from: number, size: number, delta: number, side: 'start' | 'end' | null, min: number, limit: number): [number, number] {
  if (side === 'end') {
    const room = limit > 0 ? limit - from : Infinity;
    return [from, Math.min(Math.max(size + delta, Math.min(min, room)), room)];
  }
  if (side === 'start') {
    const end = from + size;
    const smallest = Math.min(min, limit > 0 ? end : min);
    const start = Math.min(Math.max(from + delta, limit > 0 ? 0 : -Infinity), end - smallest);
    return [start, end - start];
  }
  return [from, size];
}

/** `start` with the edges `edge` names moved by the pointer's travel: at least the minimum, never outside `frame`. */
export function resizeRect(start: Rect, edge: ResizeEdge, dx: number, dy: number, frame: Frame): Rect {
  const horizontal = edge.includes('e') ? 'end' : edge.includes('w') ? 'start' : null;
  const vertical = edge.includes('s') ? 'end' : edge.includes('n') ? 'start' : null;
  const [x, width] = resizeAxis(start.x, start.width, dx, horizontal, MIN_PANEL.width, frame.width);
  const [y, height] = resizeAxis(start.y, start.height, dy, vertical, MIN_PANEL.height, frame.height);
  return { x, y, width, height };
}

/** Where a panel widens from: around its middle, or from its left edge, its pages staying where they are. */
export type WidenFrom = 'middle' | 'start';

/**
 * `rect` `by` pixels wider (narrower where `by` is less than none), around its middle or from its left edge, inside
 * `frame`; `null` where `frame` is too narrow for it.
 */
export function widened(rect: Rect, by: number, frame: Frame, from: WidenFrom = 'middle'): Rect | null {
  const width = rect.width + by;
  // From its left edge it grows only where it can stay put, or what it holds would move.
  if (laidOut(frame) && (width > frame.width || (from === 'start' && rect.x + width > frame.width))) return null;
  return clampRect({ ...rect, x: from === 'middle' ? rect.x - by / 2 : rect.x, width }, frame);
}
