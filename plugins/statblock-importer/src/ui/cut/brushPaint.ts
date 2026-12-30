import type { CutMark } from '../../cutOut/cutChoice';
import type { Rect } from '../../geometry/rect';

/** Painting a touched-up figure and the strokes over it into one canvas, which covers `area` of the page. */

export interface Sheet {
  readonly context: CanvasRenderingContext2D;
  readonly area: Rect;
  /** Canvas pixels to a page point. */
  readonly scale: number;
}

/** The sheet's longer side in pixels: sharp enough for a figure that fills a large screen's height. */
const SHEET_SIDE = 1600;

export function sheetOn(canvas: HTMLCanvasElement, area: Rect): Sheet | null {
  const [width, height] = [area[2] - area[0], area[3] - area[1]];
  const scale = SHEET_SIDE / Math.max(width, height, 1);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  return context ? { context, area, scale } : null;
}

/** The page as it shows, over the sheet's area: what a stroke that adds lets through. */
export function litPage(page: HTMLCanvasElement, size: { readonly width: number; readonly height: number }, { context, area }: Sheet): CanvasPattern | null {
  const { width, height } = context.canvas;
  const lit = new OffscreenCanvas(width, height);
  const [across, down] = [page.width / size.width, page.height / size.height];
  if (across === 0 || down === 0) return null;
  lit.getContext('2d')?.drawImage(page, area[0] * across, area[1] * down, (area[2] - area[0]) * across, (area[3] - area[1]) * down, 0, 0, width, height);
  return context.createPattern(lit, 'no-repeat');
}

/** Paints the stroke's points from the one numbered `from` on: a stroke that adds lights the page there, one that erases dims it again. */
export function paintStroke({ context, area, scale }: Sheet, { keep, radius, points }: CutMark, lit: CanvasPattern | null, from = 0): void {
  if (keep && !lit) return;
  context.save();
  context.globalCompositeOperation = keep ? 'source-over' : 'destination-out';
  context.strokeStyle = keep && lit ? lit : '#000';
  context.lineWidth = radius * 2 * scale;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  for (let at = Math.max(0, from - 1) * 2; at + 1 < points.length; at += 2) {
    const [x, y] = [(points[at]! - area[0]) * scale, (points[at + 1]! - area[1]) * scale];
    // A line to where it begins is a stroke of one point.
    if (at === Math.max(0, from - 1) * 2) context.moveTo(x, y);
    context.lineTo(x, y);
  }
  context.stroke();
  context.restore();
}

export function paintFigure({ context }: Sheet, figure: CanvasImageSource | null): void {
  const { width, height } = context.canvas;
  context.clearRect(0, 0, width, height);
  if (figure) context.drawImage(figure, 0, 0, width, height);
}

/** The strokes of `now` that came after those of `shown`; none where it is no longer the same row of strokes, as after an undo. */
export function strokesSince(shown: readonly CutMark[], now: readonly CutMark[]): readonly CutMark[] {
  return shown.every((mark, at) => mark === now[at]) ? now.slice(shown.length) : [];
}

/** What `sheet` shows now, to paint elsewhere by strokes. */
export function shownOn({ context }: Sheet): CanvasPattern | null {
  return context.createPattern(context.canvas, 'no-repeat');
}

/**
 * Lays on `ghost` what `sheet` shows, under what of an earlier ghost still shows (`left`, its opacity): over a sheet
 * painted anew it then looks as before, and fades.
 */
export function keepGhost(ghost: Sheet, sheet: Sheet, left: number): void {
  const { context } = ghost;
  const { width, height } = context.canvas;
  context.save();
  context.globalCompositeOperation = 'destination-in';
  context.fillStyle = `rgb(0 0 0 / ${left})`;
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = 'destination-over';
  context.drawImage(sheet.context.canvas, 0, 0);
  context.restore();
}
