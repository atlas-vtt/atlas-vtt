/*
 * The rule for merging a selection's boxes into one per line (`mergeable`, `mergeLineRects`) is adapted from PDF++
 * (src/lib/highlights/geometry.ts), MIT License, Copyright (c) 2023 Ryota Ushio; see THIRD_PARTY_NOTICES.md.
 */
import type { Rect } from '../geometry/rect';
import type { Matrix, ReaderLine } from './readerTypes';

/** The reader's geometry: characters to boxes, boxes merged per line, page space to PDF user space and back. Pure. */

/** `[left, bottom, right, top]` in PDF user space (origin bottom left), whole points. */
export type UserRect = readonly [number, number, number, number];

/** The box of character `index` of a line. */
export function charRect(line: Pick<ReaderLine, 'boxes'>, index: number): Rect {
  const at = index * 4;
  return [line.boxes[at] ?? 0, line.boxes[at + 1] ?? 0, line.boxes[at + 2] ?? 0, line.boxes[at + 3] ?? 0];
}

function mergeableAcross(a: Rect, b: Rect): boolean {
  const height = Math.max(Math.abs(a[3] - a[1]), Math.abs(b[3] - b[1]));
  return Math.abs((a[1] + a[3]) / 2 - (b[1] + b[3]) / 2) < height * 0.5;
}

/** Boxes of text set top to bottom: tall, narrow, and standing over each other. */
function mergeableDown(a: Rect, b: Rect): boolean {
  const width = Math.max(Math.abs(a[2] - a[0]), Math.abs(b[2] - b[0]));
  const tall = (rect: Rect): boolean => Math.abs(rect[3] - rect[1]) / Math.max(1e-6, Math.abs(rect[2] - rect[0])) > 0.85;
  return Math.abs(a[0] - b[0]) < width * 0.1 && Math.abs(a[2] - b[2]) < width * 0.1 && tall(a) && tall(b);
}

function merged(a: Rect, b: Rect): Rect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Boxes in reading order merged into one per line: a box joins the one before it while they share a line. */
export function mergeLineRects(rects: readonly Rect[]): Rect[] {
  const lines: Rect[] = [];
  for (const rect of rects) {
    if (rect[2] - rect[0] <= 0 && rect[3] - rect[1] <= 0) continue;
    const last = lines.at(-1);
    if (last && (mergeableAcross(last, rect) || mergeableDown(last, rect))) lines[lines.length - 1] = merged(last, rect);
    else lines.push(rect);
  }
  return lines;
}

export function applyMatrix(matrix: Matrix, x: number, y: number): readonly [number, number] {
  const [a, b, c, d, e, f] = matrix;
  return [a * x + c * y + e, b * x + d * y + f];
}

export function invertMatrix(matrix: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = matrix;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** The box around `rect`'s four corners once moved by `matrix`, as `[minX, minY, maxX, maxY]`. */
function transformedBox(rect: readonly [number, number, number, number], matrix: Matrix): readonly [number, number, number, number] {
  const corners = [applyMatrix(matrix, rect[0], rect[1]), applyMatrix(matrix, rect[2], rect[1]), applyMatrix(matrix, rect[0], rect[3]), applyMatrix(matrix, rect[2], rect[3])];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** A box of the page in PDF user space, `toPage` being the page's matrix from user space; rounded outwards to whole points. */
export function userRectOf(rect: Rect, toPage: Matrix): UserRect | null {
  const toUser = invertMatrix(toPage);
  if (!toUser) return null;
  const [left, bottom, right, top] = transformedBox(rect, toUser);
  return [Math.floor(left), Math.floor(bottom), Math.ceil(right), Math.ceil(top)];
}

/** A box in PDF user space as a box of the page. */
export function pageRectOf(rect: UserRect, toPage: Matrix): Rect {
  const [x0, y0, x1, y1] = transformedBox(rect, toPage);
  return [x0, y0, x1, y1];
}

/** The height on the page of a point in PDF user space; `x` matters only on a turned page. */
export function pageHeightOf(x: number, y: number, toPage: Matrix): number {
  return applyMatrix(toPage, x, y)[1];
}

/** Whether every edge of `a` lies within `tolerance` points of `b`'s. */
export function sameRect(a: Rect, b: Rect, tolerance: number): boolean {
  return a.every((value, index) => Math.abs(value - (b[index] ?? Number.NaN)) <= tolerance);
}

/** How a destination of the PDF names its place, as MuPDF resolves it into page space. */
export interface ResolvedDestination {
  readonly type: string;
  readonly y: number;
}

/** The height a destination shows its page at: XYZ, FitH, FitBH and FitR name one; the others show the whole page. */
export function destinationTop(destination: ResolvedDestination): number | null {
  const named = destination.type === 'XYZ' || destination.type === 'FitH' || destination.type === 'FitBH' || destination.type === 'FitR';
  return named && Number.isFinite(destination.y) ? destination.y : null;
}
