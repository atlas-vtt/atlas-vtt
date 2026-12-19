import type { DrawnHighlight } from '../../read/pageHighlightShapes';
import { HIGHLIGHT_COLORS, type HighlightColor } from '../../read/readerTypes';

export type HighlightColours = Readonly<Record<HighlightColor, string>>;

/** How strongly a highlight covers the paper, as `.asi-reader-mark` fills it on the page. */
const COVER = 0.6;

/** Each highlight colour as the importer's stylesheet sets it (`--asi-highlight-<colour>`), read where `element` stands. */
export function highlightColours(element: Element): HighlightColours {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return Object.fromEntries(HIGHLIGHT_COLORS.map((color) => [color, style?.getPropertyValue(`--asi-highlight-${color}`).trim() || 'transparent'])) as Record<HighlightColor, string>;
}

/**
 * Paints a page's highlights (`pageHighlightShapes`) into a picture of the page whose pixels show it at `scale` pixels
 * per page point, as the page draws them: each shape filled once, darkening the paper as ink does. A picture of part of
 * the page (a strip of a turning leaf) moves its context to that part first.
 */
export function paintHighlights(context: CanvasRenderingContext2D, drawn: readonly DrawnHighlight[], scale: number, colours: HighlightColours): void {
  context.save();
  context.scale(scale, scale);
  context.globalCompositeOperation = 'multiply';
  context.globalAlpha = COVER;
  for (const highlight of drawn) {
    context.fillStyle = colours[highlight.color];
    for (const shape of highlight.shapes) context.fill(new Path2D(shape.path));
  }
  context.restore();
}
