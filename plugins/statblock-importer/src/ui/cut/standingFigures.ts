import type { PagePoint } from '../../read/spreads';
import type { StandingFigure } from './cutStage';

/** A pointer this near a figure's edge, in page points, is on it: a tail or a spear is thin. */
const NEAR = 3;

let pen: OffscreenCanvasRenderingContext2D | null = null;
const paths = new WeakMap<StandingFigure, Path2D>();

function near(path: Path2D, { x, y }: PagePoint): boolean {
  pen ??= new OffscreenCanvas(1, 1).getContext('2d');
  if (!pen) return false;
  pen.lineWidth = NEAR * 2;
  return pen.isPointInPath(path, x, y) || pen.isPointInStroke(path, x, y);
}

/** Whether a point of its page lies on the figure of an outline. */
export const onOutline = (outline: string, at: PagePoint): boolean => typeof Path2D === 'undefined' || near(new Path2D(outline), at);

/** The figure under a point of its page, the smallest of those that lie there: one before another is the smaller one. */
export function figureUnder(figures: readonly StandingFigure[], at: PagePoint): StandingFigure | null {
  if (figures.length === 0 || typeof Path2D === 'undefined') return null;
  let found: StandingFigure | null = null;
  for (const figure of figures) {
    if (found && found.rect[2] - found.rect[0] <= figure.rect[2] - figure.rect[0]) continue;
    const path = paths.get(figure) ?? new Path2D(figure.outline);
    paths.set(figure, path);
    if (near(path, at)) found = figure;
  }
  return found;
}
