import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask } from '../cutOut';
import type { Place } from '../figure/pointedFigure';
import { resample } from '../figure/resample';
import { tokenSquare } from '../figure/tokenSquare';
import { emptyAt, figureUnder } from '../figure/underPoint';
import type { Rect } from '../../geometry/rect';
import { maskOf } from './figurePixels';
import type { PointAnswer, PointRequest, SeenBefore } from './pointProtocol';

export interface PointSteps {
  /** The creature at a place of an image, by its look (`FigureFinder.pointed`). */
  readonly pointed: (image: RenderedImage, at: Place, print: readonly Rect[]) => Promise<Mask | null>;
  /** A figure placed on paper, by its page alone; `null` where it must be looked for. */
  readonly paper: (bare: RenderedImage, known: Mask) => RenderedImage | null;
}

/** Even a creature printed as a solid block leaves more than this of the box around it free. */
const PANEL = 0.94;
/** Finds kept for the cuts from their squares: about a megabyte each. */
const KEPT = 4;

/** Says which creature lies at a place of page art, and the square for its token; keeps what it saw for the cut. */
export class PointHost {
  private readonly finds = new Map<string, Mask>();

  constructor(private readonly steps: PointSteps) {}

  async answer({ key, art, at, page, look }: PointRequest): Promise<PointAnswer> {
    const given = art.art ?? (art.source === 'ground' ? this.steps.paper(art.bare, art.known) : null);
    const under = given && figureUnder(maskOf(given), at);
    // What fills the box around it is a framed picture on the paper, in which the creature is yet to be found.
    if (under && shareOfBox(under) < PANEL) return squareOf(under, page, false);
    if (emptyAt(art.bare, at)) return { kind: 'nothing' };
    if (!look) return { kind: 'unsure' };
    const mask = await this.steps.pointed(art.bare, at, art.print);
    if (!mask) return { kind: 'nothing' };
    this.keep(key, mask);
    return squareOf(mask, page, true);
  }

  /** What was found before, as a mask of art that shows the part `area` of the art it was found in; `null` where it is not kept any more. */
  seen({ key, area }: SeenBefore, { width, height }: { readonly width: number; readonly height: number }): Mask | null {
    const found = this.finds.get(key);
    return found ? partOf(found, area, width, height) : null;
  }

  private keep(key: string, mask: Mask): void {
    this.finds.delete(key);
    this.finds.set(key, mask);
    const oldest = this.finds.keys().next().value;
    if (this.finds.size > KEPT && oldest !== undefined) this.finds.delete(oldest);
  }
}

function squareOf(mask: Mask, page: Rect, seen: boolean): PointAnswer {
  const square = tokenSquare(mask, page);
  return square ? { kind: 'square', square, seen } : { kind: 'nothing' };
}

/** `area` of a mask, which may reach past it, as `width` by `height` pixels. */
function partOf(mask: Mask, area: Rect, width: number, height: number): Mask {
  const [x0, y0, x1, y1] = area.map(Math.round) as [number, number, number, number];
  const [across, down] = [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
  const numbers = new Float32Array(across * down);
  for (let y = Math.max(0, y0); y < Math.min(mask.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(mask.width, x1); x++) {
    numbers[(y - y0) * across + x - x0] = mask.data[y * mask.width + x] ?? 0;
  }
  return { width, height, data: Uint8Array.from(resample({ width: across, height: down, numbers }, 1, width, height).numbers, Math.round) };
}

function shareOfBox({ width, height, data }: Mask): number {
  let [x0, y0, x1, y1, count] = [width, height, 0, 0, 0];
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at++) if ((data[at] ?? 0) > 127) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y);
    y1 = y + 1;
    count++;
  }
  return count ? count / ((x1 - x0) * (y1 - y0)) : 0;
}
