import type { PagePoint } from '../../read/spreads';
import type { StandingFigure } from './cutStage';

/** A pointer this near a figure's edge, in page points, is on it: a tail or a spear is thin. */
const NEAR = 3;

const paths = new WeakMap<StandingFigure, Path2D>();
let pen: OffscreenCanvasRenderingContext2D | null = null;

/** The figure under a point of its page, the smallest of those that lie there: one before another is the smaller one. */
export function figureUnder(figures: readonly StandingFigure[], { x, y }: PagePoint): StandingFigure | null {
  if (figures.length === 0 || typeof Path2D === 'undefined') return null;
  pen ??= new OffscreenCanvas(1, 1).getContext('2d');
  if (!pen) return null;
  pen.lineWidth = NEAR * 2;
  let found: StandingFigure | null = null;
  for (const figure of figures) {
    if (found && found.rect[2] - found.rect[0] <= figure.rect[2] - figure.rect[0]) continue;
    const path = paths.get(figure) ?? new Path2D(figure.outline);
    paths.set(figure, path);
    if (pen.isPointInPath(path, x, y) || pen.isPointInStroke(path, x, y)) found = figure;
  }
  return found;
}
