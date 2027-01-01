/** A box in PDF points, top-left origin as MuPDF reports the displayed page: `[x0, y0, x1, y1]`. */
export type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

export const EMPTY_RECT: Rect = [0, 0, 0, 0];

export function rectWidth(rect: Rect): number {
  return rect[2] - rect[0];
}

export function rectHeight(rect: Rect): number {
  return rect[3] - rect[1];
}

export function rectArea(rect: Rect): number {
  return Math.max(0, rectWidth(rect)) * Math.max(0, rectHeight(rect));
}

export function rectCentre(rect: Rect): readonly [number, number] {
  return [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2];
}

export const sameRect = (a: Rect, b: Rect): boolean => a.every((side, at) => side === b[at]);

export function unionRect(a: Rect, b: Rect): Rect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** The smallest box around all boxes, or `null` for none. */
export function unionAll(rects: readonly Rect[]): Rect | null {
  let result: Rect | null = null;
  for (const rect of rects) result = result ? unionRect(result, rect) : rect;
  return result;
}

export function intersection(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a[0], b[0]);
  const y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[2], b[2]);
  const y1 = Math.min(a[3], b[3]);
  return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null;
}

export function overlapArea(a: Rect, b: Rect): number {
  const shared = intersection(a, b);
  return shared ? rectArea(shared) : 0;
}

export function containsPoint(rect: Rect, x: number, y: number, tolerance = 0): boolean {
  return x >= rect[0] - tolerance && x <= rect[2] + tolerance && y >= rect[1] - tolerance && y <= rect[3] + tolerance;
}

/** Whether `inner` lies inside `outer`, allowing `tolerance` points on every side. */
export function containsRect(outer: Rect, inner: Rect, tolerance = 0): boolean {
  return inner[0] >= outer[0] - tolerance && inner[1] >= outer[1] - tolerance
    && inner[2] <= outer[2] + tolerance && inner[3] <= outer[3] + tolerance;
}

