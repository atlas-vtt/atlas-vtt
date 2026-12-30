import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import { outlineOfRgba } from '../../tokens/figureOutline';
import type { PageBitmap } from '../../worker/protocol';
import type { Mask, PageArt, SettleEdges } from '../cutOut';
import type { PaperFigure } from '../edges';
import { constrainedDevice, isAllocationError } from '../figure/deviceBudget';
import type { PreparedFigure } from '../figure/figureFinder';
import type { CutAnswer, CutRequest, CutWish, Stroke, TokenPictures } from './cutProtocol';
import { compact, resized, spread, type CompactMask } from './compactMask';
import { cutAgain, cutFigure, givenOf, movedTo, type FoundFigure, type GivenFigure } from './cutting';
import { boundsOf, shareFilled } from './figurePixels';

/** The steps a cut takes, and how its pixels leave the worker. */
export interface CutSteps {
  /** The figure framed in an image, looked for when it is first asked for, and not where the page's `print` is; a stroke of the user's wins where it was made. `found`: the figure, where it is known. */
  readonly prepare: (bare: RenderedImage, framed: Rect, print: readonly Rect[], found: Mask | null) => PreparedFigure;
  /** A figure placed on paper, by its page and, where that leaves doubts, by what was `seen` of it; `null` where it must be looked for. */
  readonly paper: (bare: RenderedImage, known: Mask, seen: Mask | null) => PaperFigure | null;
  readonly settle: SettleEdges;
  readonly toBitmap: (image: RenderedImage) => Promise<PageBitmap>;
  /** `square` of the image, `side` pixels wide, or the whole of it as it is, as a picture's bytes; clear where the image ends. */
  readonly encode: (image: RenderedImage, square: Rect, side: number) => Promise<ArrayBuffer>;
  /** Makes ready what the first cut would have to wait for. */
  readonly warm?: () => Promise<void>;
}

/** Art kept for corrections: some 15 MB each at the size figures are looked for (1 on constrained mobile WebViews). */
const keptLimit = (): number => (constrainedDevice() ? 1 : 4);
/** What figures were found to be, kept for their import: some 15 KB each. */
const keptFoundLimit = (): number => (constrainedDevice() ? 64 : 200);
/** A figure that fills less than this share of the square framed is a speck in it, or a neighbour beside it. */
const LEAST_SHARE = 0.01;

interface Held {
  readonly art: PageArt;
  readonly framed: Rect;
  readonly figure: PreparedFigure;
  readonly given: GivenFigure | null;
  /** What of `given` is meant, where that is not all of it. */
  readonly start: Mask | null;
  last: { readonly of: string; readonly figure: RenderedImage | null } | null;
}

/** A figure cut, whose pixels are still to be handed over, or an answer without any. */
export type Resolved = { readonly kind: 'answered'; readonly answer: CutAnswer } | { readonly kind: 'cut'; readonly figure: RenderedImage | null };

/** Puts `value` last in `map`, which holds at most `most`: the one used longest ago goes. */
function keep<V>(map: Map<string, V>, key: string, value: V, most: number): void {
  map.delete(key);
  map.set(key, value);
  const oldest = map.keys().next().value;
  if (map.size > most && oldest !== undefined) map.delete(oldest);
}

const foundKey = (key: string, strokes: readonly Stroke[]): string => `${key}|${JSON.stringify(strokes)}`;

interface KeptFound {
  readonly found: FoundFigure;
  /** The figure's longer side; `null` where it is none, absent until it was cut. */
  readonly side?: number | null;
}

/** Cuts figures out of page art handed to it, and keeps the last few for the user's corrections. */
export class CutHost {
  private readonly held = new Map<string, Held>();
  private readonly found = new Map<string, KeptFound>();

  constructor(private readonly steps: CutSteps) {}

  async answer(request: CutRequest): Promise<CutAnswer> {
    const resolved = await this.resolve(request);
    return resolved.kind === 'answered' ? resolved.answer : this.finish(resolved.figure, request.wish);
  }

  /** The cut itself, one after the other: each takes the graphics card or a whole core. */
  async resolve({ key, from, strokes, wish }: CutRequest): Promise<Resolved> {
    if (wish.kind === 'warm') {
      await this.steps.warm?.();
      return { kind: 'answered', answer: { kind: 'warmed' } };
    }
    if (from?.finer) {
      const figure = this.finer(from.art, from.framed, foundKey(from.finer.key, from.finer.strokes), strokes);
      return figure ? { kind: 'cut', figure } : { kind: 'answered', answer: { kind: 'gone' } };
    }
    if (wish.kind === 'find' && !from) {
      const side = this.found.get(foundKey(key, strokes))?.side;
      if (side !== undefined) return { kind: 'answered', answer: { kind: 'found', side } };
    }
    const held = from ? await this.taken(key, from) : this.held.get(key);
    if (!held) return { kind: 'answered', answer: { kind: 'gone' } };
    if (!from?.onlyArt) keep(this.held, key, held, keptLimit());
    const figure = await this.figure(key, held, strokes);
    if (wish.kind !== 'find') return { kind: 'cut', figure };
    const bounds = figure && boundsOf(figure);
    return { kind: 'answered', answer: { kind: 'found', side: bounds && Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) } };
  }

  /** Hands a cut's pixels over; several may be under way beside the next cut. */
  async finish(figure: RenderedImage | null, wish: CutWish): Promise<CutAnswer> {
    if (wish.kind === 'token') return { kind: 'token', pictures: figure && (await this.pictures(figure, wish.square, wish.side)) };
    if (!figure) return { kind: 'figure', figure: null };
    const outline = wish.kind === 'figure' && wish.area ? { outline: outlineOfRgba(figure.rgba, figure.width, figure.height, wish.area) } : {};
    return { kind: 'figure', figure: await this.steps.toBitmap(figure), ...outline };
  }

  /** The figure of the square of this key is known before it is cut. */
  readonly know = (key: string, found: FoundFigure): void => keep(this.found, foundKey(key, []), { found }, keptFoundLimit());

  private async taken(key: string, { art, framed, like }: NonNullable<CutRequest['from']>): Promise<Held> {
    const { width, height } = art.bare;
    const near = like && this.found.get(foundKey(like.key, []))?.found;
    if (near && !this.found.has(foundKey(key, []))) this.know(key, movedTo(near, like.area, width, height));
    const known = this.found.get(foundKey(key, []))?.found;
    const mask = known?.is ? resized(spread(known.is), width, height) : null;
    const figure = this.steps.prepare(art.bare, framed, art.print, known?.given ? null : mask);
    return { art, framed, figure, given: await this.given(art, known?.seen ?? null, figure), start: known?.given ? mask : null, last: null };
  }

  /** The figure as its page gives it; looked at where the page leaves plain paper in it doubtful. */
  private async given(art: PageArt, seen: CompactMask | null, figure: PreparedFigure): Promise<GivenFigure | null> {
    const first = this.givenBy(art, seen);
    if (seen || !first?.doubtful) return first;
    try {
      return this.givenBy(art, compact(await figure.mask()));
    } catch (error: unknown) {
      console.warn('[Atlas Books] A figure could not be looked at, and is cut by its page alone', error);
      return first;
    }
  }

  private givenBy({ art, source, bare, known }: PageArt, seen: CompactMask | null): (GivenFigure & { readonly doubtful: boolean }) | null {
    if (art || source !== 'ground') return art && { ...givenOf(art), doubtful: false };
    const placed = this.steps.paper(bare, known, seen && resized(spread(seen), bare.width, bare.height));
    return placed && { ...givenOf(placed.image), ...(seen ? { seen } : {}), doubtful: placed.doubtful };
  }

  /** The figure found under `of`, from finer art of its square; `null` where that is not known any more, or cannot be cut the same. */
  private finer(art: PageArt, framed: Rect, of: string, strokes: readonly Stroke[]): RenderedImage | null {
    const kept = this.found.get(of);
    if (!kept) return null;
    try {
      const figure = cutAgain(art, this.givenBy(art, kept.found.seen ?? null), kept.found, strokes, this.steps.settle);
      return figure && shareFilled(figure, framed) >= LEAST_SHARE ? figure : null;
    } catch (error: unknown) {
      if (!isAllocationError(error)) throw error;
      return null;
    }
  }

  private async figure(key: string, held: Held, strokes: readonly Stroke[]): Promise<RenderedImage | null> {
    const of = foundKey(key, strokes);
    if (held.last?.of === of) return held.last.figure;
    try {
      const known = this.found.get(of);
      const again = known && cutAgain(held.art, held.given, known.found, strokes, this.steps.settle);
      const image = again ?? await this.cut(of, held, strokes);
      const figure = shareFilled(image, held.framed) >= LEAST_SHARE ? image : null;
      held.last = { of, figure };
      return figure;
    } catch (error: unknown) {
      if (!isAllocationError(error)) throw error;
      // Drop cached art and degrade to "No figure found" instead of crashing a constrained WebView.
      this.held.clear();
      console.warn('Atlas Books could not allocate memory to cut this figure.', error);
      return null;
    }
  }

  private async cut(of: string, { art, framed, given, start, figure }: Held, strokes: readonly Stroke[]): Promise<RenderedImage> {
    const { image, found } = await cutFigure(art, given, start, figure, strokes, this.steps.settle);
    const bounds = shareFilled(image, framed) >= LEAST_SHARE ? boundsOf(image) : null;
    const side = bounds && Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]);
    keep(this.found, of, { found, side }, keptFoundLimit());
    return image;
  }

  private async pictures(figure: RenderedImage, square: Rect, side: number): Promise<TokenPictures | null> {
    const bounds = boundsOf(figure);
    if (!bounds) return null;
    const [x0, y0, x1] = bounds;
    const width = x1 - x0;
    const [image, whole] = await Promise.all([this.steps.encode(figure, square, side), this.steps.encode(figure, bounds, width)]);
    const frame = { x: (square[0] - x0) / width, y: (square[1] - y0) / width, side: (square[2] - square[0]) / width };
    return { image, whole: { image: whole, frame } };
  }
}
