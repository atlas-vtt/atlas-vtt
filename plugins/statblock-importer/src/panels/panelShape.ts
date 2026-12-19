import { clampRect, MIN_PANEL, type Frame, type Rect, type ResizeEdge } from './panelGeometry';

/**
 * The proportion a floating panel's box keeps while its page asks for one (`PanelHandle.setShape`): the box's width
 * is `ratio` times its height plus `gap` pixels that do not scale, such as the spine between two pages.
 */
export interface PanelShape {
  readonly ratio: number;
  readonly gap: number;
}

/**
 * What a panel's changes of shape leave it to go back to: the box of the other kind (its shaped box while it has no
 * shape, its plain box while it has one), which holds only while the panel stands at `at`, where the last change, or
 * its opening, put it. `other` is null until the panel first had a shape.
 */
export interface ShapeMemory {
  readonly at: Rect;
  readonly other: Rect | null;
}

/** The shape a panel's floating box keeps, null for none, and what its changes of shape left it to go back to. */
export interface Shaping {
  readonly shape: PanelShape | null;
  readonly memory: ShapeMemory;
}

/** A panel's box as its shape governs it. */
export interface ShapedBox extends Shaping {
  readonly rect: Rect;
}

export const sameShape = (a: PanelShape | null, b: PanelShape | null): boolean => a === b || (!!a && !!b && a.ratio === b.ratio && a.gap === b.gap);

const sameRect = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

const laidOut = (frame: Frame): boolean => frame.width > 0 && frame.height > 0;

/** Whole pixels, so the page inside, which reads its room in whole pixels, fills the box to within a pixel. */
export const widthOf = (shape: PanelShape, height: number): number => Math.round(shape.ratio * height + shape.gap);

const heightOf = (shape: PanelShape, width: number): number => (width - shape.gap) / shape.ratio;

/**
 * The height of a box of `shape` nearest `wanted`: at least the smallest panel's width and height, at most what fits
 * `room`; where both cannot hold, the room wins.
 */
function heightIn(shape: PanelShape, wanted: number, room: Frame): number {
  const least = Math.max(MIN_PANEL.height, heightOf(shape, MIN_PANEL.width));
  const most = laidOut(room) ? Math.floor(Math.min(room.height, heightOf(shape, room.width))) : Infinity;
  return Math.max(1, Math.min(Math.round(Math.max(wanted, least)), most));
}

/** `at` moved so that `size` from it lies inside 0 to `limit`, where the layer has a size. */
const inside = (at: number, size: number, limit: number): number => (limit > 0 ? Math.min(Math.max(at, 0), Math.max(0, limit - size)) : at);

/** Where a box `was` long from `from` starts at `size` along one axis: from the edge it keeps, else around its middle. */
function placeAxis(from: number, was: number, size: number, side: 'start' | 'end' | null, limit: number): number {
  return inside(side === 'end' ? from : side === 'start' ? from + was - size : from + (was - size) / 2, size, limit);
}

/** `rect` given `shape` at `height` (its own by default) around its middle, inside `frame`. */
export function shapeRect(rect: Rect, shape: PanelShape, frame: Frame, height = rect.height): Rect {
  const h = heightIn(shape, height, frame);
  const w = widthOf(shape, h);
  return { x: placeAxis(rect.x, rect.width, w, null, frame.width), y: placeAxis(rect.y, rect.height, h, null, frame.height), width: w, height: h };
}

const sideOf = (edge: ResizeEdge, end: 'e' | 's', start: 'w' | 'n'): 'start' | 'end' | null => (edge.includes(end) ? 'end' : edge.includes(start) ? 'start' : null);

const grown = (side: 'start' | 'end' | null, delta: number): number => (side === 'end' ? delta : side === 'start' ? -delta : 0);

/** How far a box may reach along one axis with the edge it keeps where it is. */
const roomAlong = (from: number, size: number, side: 'start' | 'end' | null, limit: number): number => (side === 'end' ? limit - from : side === 'start' ? from + size : limit);

/**
 * `start` resized by the edges `edge` names, the pointer moved by `dx`, `dy`, keeping `shape`: a side moves the
 * other axis around its middle, a corner follows the axis the pointer moved further along. The edges opposite stay.
 */
export function resizeShaped(start: Rect, edge: ResizeEdge, dx: number, dy: number, frame: Frame, shape: PanelShape): Rect {
  const across = sideOf(edge, 'e', 'w');
  const down = sideOf(edge, 's', 'n');
  const byHeight = start.height + grown(down, dy);
  const byWidth = heightOf(shape, start.width + grown(across, dx));
  const wanted = !across ? byHeight : !down ? byWidth : Math.abs(byWidth - start.height) > Math.abs(byHeight - start.height) ? byWidth : byHeight;
  const room = laidOut(frame) ? { width: roomAlong(start.x, start.width, across, frame.width), height: roomAlong(start.y, start.height, down, frame.height) } : frame;
  const height = heightIn(shape, wanted, room);
  const width = widthOf(shape, height);
  return {
    x: placeAxis(start.x, start.width, width, across, frame.width),
    y: placeAxis(start.y, start.height, height, down, frame.height),
    width,
    height,
  };
}

/** The box a panel's shape governs, kept inside `frame` as the layer's size changes. */
export function fitShaped(rect: Rect, shape: PanelShape | null, frame: Frame): Rect {
  return shape ? shapeRect(rect, shape, frame) : clampRect(rect, frame);
}

/**
 * A panel's box as its shape changes to `next`. Going back to the shape it had before, where the last change put it,
 * gives back the box it had then. Otherwise a shape kept around the middle and the height (`opened`, the height a
 * shaped panel was last left at, for a panel that has had no shape since it opened), a plain box of the size it had
 * before from the shaped box's top left, as a window opens out from where it stands (Zen mode left after the GM moved
 * or resized the pages), or a new shape at the same height. Null where the shape stays.
 */
export function reshape(box: ShapedBox, next: PanelShape | null, frame: Frame, opened: number | null): ShapedBox | null {
  const { rect, shape, memory } = box;
  if (sameShape(shape, next)) return null;
  const stayed = sameRect(rect, memory.at);
  const back = stayed ? memory.other : null;
  let to: Rect;
  if (shape && next) to = shapeRect(rect, next, frame);
  else if (next) to = back ? shapeRect(back, next, frame) : shapeRect(rect, next, frame, stayed && memory.other === null ? opened ?? rect.height : rect.height);
  else if (back) to = clampRect(back, frame);
  else to = clampRect({ ...(memory.other ?? rect), x: rect.x, y: rect.y }, frame);
  // Between two shapes the plain box stays the one to go back to.
  const other = shape && next ? memory.other ?? rect : rect;
  return { rect: to, shape: next, memory: { at: to, other } };
}

/** A box of `size` around the middle of `rect`. */
export function around(rect: Rect, size: Pick<Rect, 'width' | 'height'>): Rect {
  return { x: rect.x + (rect.width - size.width) / 2, y: rect.y + (rect.height - size.height) / 2, width: size.width, height: size.height };
}
