import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask, PageArt, SettleEdges } from '../cutOut';
import type { PreparedFigure } from '../figure/figureFinder';
import { compact, partOf, resized, spread, type CompactMask } from './compactMask';
import type { Stroke } from './cutProtocol';
import { corrected, croppedMask, croppedPixels, maskOf, onSize } from './figurePixels';

/** What a cut came to, kept so that finer art of the same square can be cut just so: the user gets the figure they saw. */
export interface FoundFigure {
  /** The page gives the figure itself; else the network found it. */
  readonly given: boolean;
  /** The figure's outline, after the user's strokes; `null` for one the page gives and nobody corrected. */
  readonly is: CompactMask | null;
  /** The outline the page gives, where it was corrected. */
  readonly was: CompactMask | null;
  /** What the figure looks like, where its page left something doubtful (`PaperFigure`). */
  readonly seen?: CompactMask;
}

/** The figure as the page itself gives it, and its outline. */
export interface GivenFigure {
  readonly image: RenderedImage;
  readonly outline: Mask;
  readonly seen?: CompactMask;
}

/** How far around a stroke that keeps, by its radius, the page's word is open again: the figure is wider than the stroke. */
const OPEN_AROUND = 3;
/** The share of a stroke's radius that is certain; towards its rim the edge finds its own way. */
const CERTAIN = 0.7;
/** Pixels around a figure its edge is settled with. */
const MARGIN = 48;

/** The figure of the user's strokes on `art`, and what it came to. `start`: what they are made on, where that is not all the page gives. */
export async function cutFigure({ bare, known }: PageArt, given: GivenFigure | null, start: Mask | null, figure: PreparedFigure, strokes: readonly Stroke[], settle: SettleEdges): Promise<{ readonly image: RenderedImage; readonly found: FoundFigure }> {
  if (given) {
    if (strokes.length === 0) return { image: given.image, found: { given: true, is: null, was: null, ...seenOf(given) } };
    const steered = await figure.steer(strokes, start ?? given.outline);
    return { image: corrected(given.image, given.outline, steered, settle(bare, steered, unsaid(bare))), found: { given: true, is: compact(steered), was: compact(given.outline), ...seenOf(given) } };
  }
  const likely = strokes.length === 0 ? await figure.mask() : await figure.steer(strokes);
  return { image: settle(bare, likely, overKnown(known, strokes)), found: { given: false, is: compact(likely), was: null } };
}

/** The figure `found` was, cut again from `art` of the same place in another size; `null` where the page gives none there now, or gives one it did not before. */
export function cutAgain({ bare, known }: PageArt, given: GivenFigure | null, found: FoundFigure, strokes: readonly Stroke[], settle: SettleEdges): RenderedImage | null {
  if (found.given !== (given !== null)) return null;
  if (given && !found.is) return given.image;
  if (!found.is) return null;
  const { width, height } = bare;
  const is = resized(spread(found.is), width, height);
  const area = around(is);
  if (!area) return null;
  // Only the figure's own part of the page: its edge takes no other pixels, and finer art has many.
  const near = croppedPixels(bare, area);
  const likely = croppedMask(is, area);
  if (!given) return onSize(settle(near, likely, croppedMask(overKnown(known, strokes), area)), area, bare);
  const was = found.was && resized(spread(found.was), width, height);
  return corrected(given.image, was ?? given.outline, is, onSize(settle(near, likely, unsaid(near)), area, bare));
}

/** Where `mask` holds anything, with room for an edge. */
function around({ width, height, data }: Mask): Rect | null {
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] === 0) continue;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      y1 = y + 1;
    }
  }
  return x1 > x0 ? [Math.max(0, x0 - MARGIN), Math.max(0, y0 - MARGIN), Math.min(width, x1 + MARGIN), Math.min(height, y1 + MARGIN)] : null;
}

const seenOf = ({ seen }: GivenFigure): Pick<FoundFigure, 'seen'> => (seen ? { seen } : {});

export const givenOf = (image: RenderedImage): GivenFigure => ({ image, outline: maskOf(image) });

/** Nothing said for certain of an image. */
function unsaid({ width, height }: RenderedImage): Mask {
  return { width, height, data: new Uint8Array(width * height).fill(128) };
}

/**
 * `known`, with the middle of each stroke certain as the user said, and open around those that keep what it ruled out:
 * what the page says for certain is a guess about what the user meant.
 */
function overKnown(known: Mask, strokes: readonly Stroke[]): Mask {
  if (strokes.length === 0) return known;
  const { width, height } = known;
  const data = known.data.slice();
  const near = ({ points }: Stroke, reach: number, mark: (at: number) => void): void => {
    for (let point = 0; point + 1 < points.length; point += 2) {
      const [px, py] = [points[point]!, points[point + 1]!];
      for (let y = Math.max(0, Math.ceil(py - reach)); y <= Math.min(height - 1, py + reach); y++) {
        for (let x = Math.max(0, Math.ceil(px - reach)); x <= Math.min(width - 1, px + reach); x++) {
          if ((x - px) ** 2 + (y - py) ** 2 <= reach * reach) mark(y * width + x);
        }
      }
    }
  };
  for (const stroke of strokes) {
    if (stroke.keep) near(stroke, stroke.radius * OPEN_AROUND, (at) => { if (data[at] === 0) data[at] = 128; });
    near(stroke, stroke.radius * CERTAIN, (at) => { data[at] = stroke.keep ? 255 : 0; });
  }
  return { width, height, data };
}

/** `found` as it is in art of `width` by `height` pixels that shows the part `area` of its own. */
export function movedTo({ given, is, was, seen }: FoundFigure, area: Rect, width: number, height: number): FoundFigure {
  const moved = (mask: CompactMask): CompactMask => compact(partOf(spread(mask), area, width, height));
  return { given, is: is && moved(is), was: was && moved(was), ...(seen ? { seen: moved(seen) } : {}) };
}
