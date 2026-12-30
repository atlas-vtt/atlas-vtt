import type { Rect } from '../geometry/rect';
import type { RenderedImage } from '../source/pdfTypes';

/**
 * A figure cut out of a book's page for a token: the page's art without its text and without what lies behind it. Three
 * steps, each a pure function over plain pixels in the PDF's worker: what the page itself says of the square
 * (`PageArt`), which pixels are the figure where the page does not say (`PreparedFigure`, `figure/figureFinder.ts`), and the clean edge (`SettleEdges`).
 */

/** How much of each pixel is the figure, 0 to 255, row by row. */
export interface Mask {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/**
 * How the book holds the art: with its own transparency (`stored`, exact), on a plain or known ground such as white or
 * the page's paper (`ground`), or painted into a scene or a flattened page (`painted`), where only its look tells.
 */
export type ArtSource = 'stored' | 'ground' | 'painted';

export interface PageArt {
  readonly source: ArtSource;
  /** The area as the page shows it without its text: opaque. */
  readonly bare: RenderedImage;
  /** The art as the book stores it, straight alpha, colours free of the ground; `null` where the book stores none. */
  readonly art: RenderedImage | null;
  /**
   * What the page says for certain: 255 the figure and nothing of the ground, 0 the ground alone; 128 where it does not say.
   * A pixel both share, as every edge has, is neither: marked 255 it would keep the ground's colour as a rim.
   */
  readonly known: Mask;
  /** Where the page's lines of type lie, in pixels of `bare`: taken out of it, or, over a scan, unseen where its picture shows them. */
  readonly print: readonly Rect[];
}

/** The part of an image the user framed as the token, in its pixels: the figure meant is the one it is about. */
export type Framed = Rect;

/**
 * The figure with a clean edge: straight alpha, and colours in which the ground no longer shows. In `painted` art no ground
 * is looked for: the margin around a painting is not what lies behind its figure.
 */
export type SettleEdges = (bare: RenderedImage, likely: Mask, known: Mask, painted: boolean) => RenderedImage;
