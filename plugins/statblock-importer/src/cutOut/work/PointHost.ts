import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask, PageArt } from '../cutOut';
import type { PaperFigure } from '../edges';
import type { Place, PointedFigures } from '../figure/pointedFigure';
import { onPrint, printBlocks } from '../figure/printBlocks';
import { tokenSquare } from '../figure/tokenSquare';
import { emptyAt, figureUnder } from '../figure/underPoint';
import { compact, partOf, type CompactMask } from './compactMask';
import { maskOf } from './figurePixels';
import type { PointedFound } from './pointedFound';
import type { PointAnswer, PointRequest } from './pointProtocol';
import { onPage, placeOf, pointKey, within } from './squarePlace';

export interface PointSteps {
  /** What a place of an image may mean, by its look (`FigureFinder.pointed`). */
  readonly pointed: (image: RenderedImage, at: Place, print: readonly Rect[]) => Promise<PointedFigures | null>;
  /** A figure placed on paper, by its page alone; `null` where it must be looked for. */
  readonly paper: (bare: RenderedImage, known: Mask) => PaperFigure | null;
  /** Keeps what was found at a place, for the cuts that follow. */
  readonly know: (key: string, pointed: PointedFound) => void;
}

/** Even a creature printed as a solid block leaves more than this of the box around it free. */
const PANEL = 0.94;

/** Says which creature lies at a place of a page, and the square for its token; the cut of that square asks nothing more. */
export class PointHost {
  /** The place last looked at: a creature clicked again is another reading of the same look. */
  private last: { readonly of: string; readonly figures: Promise<PointedFigures | null> } | null = null;

  constructor(private readonly steps: PointSteps) {}

  async answer(request: PointRequest): Promise<PointAnswer> {
    const { art, place, turn, look, nearest } = request;
    const at: Place = { x: (request.at.x - place.area[0]) * place.scale, y: (request.at.y - place.area[1]) * place.scale };
    if (onPrint(printBlocks(art.print), at.x, at.y)) return { kind: 'nothing' };
    const given = art.art ?? (art.source === 'ground' ? this.steps.paper(art.bare, art.known)?.image ?? null : null);
    const outline = given && maskOf(given);
    const under = outline && figureUnder(outline, at, nearest);
    // What fills the box around it is a framed picture on the paper, in which the creature is yet to be found.
    const told = under && shareOfBox(under) < PANEL ? under : null;
    if (told && turn === 0) return this.square(request, told, outline);
    if (!told && emptyAt(art.bare, at)) return { kind: 'nothing' };
    if (!look) return { kind: 'unsure' };
    const figures = await this.look(request, art, at);
    // A figure the page gives comes first, and again after all that was seen in it.
    const index = turn % ((figures?.count ?? 0) + (told ? 1 : 0) || 1) - (told ? 1 : 0);
    if (told && (index < 0 || !figures)) return this.square(request, told, outline);
    if (!figures) return { kind: 'nothing' };
    return this.square(request, await figures.mask(index), told ? outline : null);
  }

  private look({ page, at, place }: PointRequest, art: PageArt, inArt: Place): Promise<PointedFigures | null> {
    const of = JSON.stringify([page, at.x, at.y, place.area]);
    if (this.last?.of !== of) {
      const figures = this.steps.pointed(art.bare, inArt, art.print);
      this.last = { of, figures };
      figures.catch(() => { this.last = null; });
    }
    return this.last?.figures ?? Promise.resolve(null);
  }

  /** The square of `mask`, whose figure is kept for the cut: found by its look, or what is meant of the `outline` the page gives. */
  private square({ page, size, place, at, turn, nearest }: PointRequest, mask: Mask, outline: Mask | null): PointAnswer {
    const inArt = tokenSquare(mask, within([0, 0, size.width, size.height], place));
    if (!inArt) return { kind: 'nothing' };
    const square = onPage(inArt, place);
    const own = placeOf(square, size);
    const { area, scale } = own;
    const part = (of: Mask): CompactMask => compact(partOf(of, within(area, place), Math.round((area[2] - area[0]) * scale), Math.round((area[3] - area[1]) * scale)));
    const some = outline && leavesOut(mask, outline) ? { given: true, is: part(shared(mask, outline)), was: part(outline) } : null;
    const found = outline ? some : { given: false, is: part(mask), was: null };
    this.steps.know(pointKey(page, { x: at.x, y: at.y, turn, told: nearest }), { square, place: own, found });
    return { kind: 'square', square };
  }
}

/** A mask that lacks less than this of an outline is that outline. */
const TRIFLE = 0.01;

function leavesOut(mask: Mask, outline: Mask): boolean {
  let [all, left] = [0, 0];
  outline.data.forEach((value, at) => {
    if (value <= 127) return;
    all++;
    if ((mask.data[at] ?? 0) <= 127) left++;
  });
  return left > all * TRIFLE;
}

const shared = (mask: Mask, outline: Mask): Mask => ({ ...outline, data: outline.data.map((value, at) => Math.min(value, mask.data[at] ?? 0)) });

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
