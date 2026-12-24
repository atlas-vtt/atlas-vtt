import type { Rect } from './scanTypes';

/** A rectangle in a raster `factor` times as large, on whole pixels. */
export function scaled(rect: Rect, factor: number): Rect {
  return { x0: Math.round(rect.x0 * factor), x1: Math.round(rect.x1 * factor), y0: Math.round(rect.y0 * factor), y1: Math.round(rect.y1 * factor) };
}

export function areaOf(rect: Rect): number {
  return (rect.x1 - rect.x0) * (rect.y1 - rect.y0);
}

/** The area two rectangles have in common; 0 where they do not overlap. */
export function sharedArea(a: Rect, b: Rect): number {
  return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
}
