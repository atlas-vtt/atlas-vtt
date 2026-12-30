import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { PageBitmap } from '../../worker/protocol';
import type { Mask, PageArt, SettleEdges } from '../cutOut';
import type { PreparedFigure } from '../figure/figureFinder';
import type { CutAnswer, CutRequest, Stroke, TokenPictures } from './cutProtocol';
import { boundsOf, dropped, joined, maskOf } from './figurePixels';

/** The steps a cut takes, and how its pixels leave the worker. */
export interface CutSteps {
  /** The figure framed in an image, looked for when it is first asked for; a stroke of the user's wins where it was made. */
  readonly prepare: (bare: RenderedImage, framed: Rect) => PreparedFigure;
  readonly settle: SettleEdges;
  readonly toBitmap: (image: RenderedImage) => Promise<PageBitmap>;
  /** `square` of the image, `side` pixels wide, or the whole of it as it is, as a picture's bytes; clear where the image ends. */
  readonly encode: (image: RenderedImage, square: Rect, side: number) => Promise<ArrayBuffer>;
}

/** Art kept for corrections: some 15 MB each at the size tokens are cut at. */
const KEPT = 4;
/** A figure of less than this share of the square framed is a speck, not what the user framed. */
const LEAST_SHARE = 0.01;

interface Held {
  readonly art: PageArt;
  readonly framed: Rect;
  readonly figure: PreparedFigure;
  /** The outline of the book's own art, which corrections of it start from. */
  readonly stored: Mask | null;
  last: { readonly of: string; readonly figure: RenderedImage | null } | null;
}

/** Cuts figures out of page art handed to it, and keeps the last few for the user's corrections. */
export class CutHost {
  private readonly held = new Map<string, Held>();

  constructor(private readonly steps: CutSteps) {}

  async answer(request: CutRequest): Promise<CutAnswer> {
    const { key, from, strokes, wish } = request;
    const held: Held | undefined = from ? this.taken(from) : this.held.get(key);
    if (!held) return { kind: 'gone' };
    this.hold(key, held);
    const figure = await this.figure(held, strokes);
    if (wish.kind === 'token') return { kind: 'token', pictures: figure && (await this.pictures(figure, wish.square, wish.side)) };
    return { kind: 'figure', figure: figure && (await this.steps.toBitmap(figure)) };
  }

  private taken({ art, framed }: NonNullable<CutRequest['from']>): Held {
    return { art, framed, figure: this.steps.prepare(art.bare, framed), stored: art.art && maskOf(art.art), last: null };
  }

  /** `held` as the art last asked for; the one asked for longest ago goes. */
  private hold(key: string, held: Held): void {
    this.held.delete(key);
    this.held.set(key, held);
    const oldest = this.held.keys().next().value;
    if (this.held.size > KEPT && oldest !== undefined) this.held.delete(oldest);
  }

  private async figure(held: Held, strokes: readonly Stroke[]): Promise<RenderedImage | null> {
    const of = JSON.stringify(strokes);
    if (held.last?.of === of) return held.last.figure;
    const cut = await this.cut(held, strokes);
    const [x0, y0, x1, y1] = held.framed;
    const bounds = boundsOf(cut);
    const figure = bounds && bounds.filled >= LEAST_SHARE * Math.max(1, (x1 - x0) * (y1 - y0)) ? cut : null;
    held.last = { of, figure };
    return figure;
  }

  private async cut(held: Held, strokes: readonly Stroke[]): Promise<RenderedImage> {
    const { figure, stored } = held;
    const { bare, art, known } = held.art;
    if (art && stored) {
      if (strokes.length === 0) return art;
      // The book's own edge stays wherever the user leaves the figure as it is; what they add is cut from the page.
      const steered = await figure.steer(strokes, stored);
      const added = strokes.some(({ keep }) => keep) ? this.steps.settle(bare, steered, unsaid(bare)) : null;
      return added ? joined(dropped(art, steered), added) : dropped(art, steered);
    }
    if (strokes.length === 0) return this.steps.settle(bare, await figure.mask(), known);
    // What the page says for certain is a guess about what the user meant: their strokes come over it.
    const steered = await figure.steer(strokes);
    return this.steps.settle(bare, steered, overKnown(known, strokes));
  }

  private async pictures(figure: RenderedImage, square: Rect, side: number): Promise<TokenPictures | null> {
    const bounds = boundsOf(figure);
    if (!bounds) return null;
    const [x0, y0, x1] = bounds.rect;
    const width = x1 - x0;
    const [image, whole] = await Promise.all([this.steps.encode(figure, square, side), this.steps.encode(figure, bounds.rect, width)]);
    const frame = { x: (square[0] - x0) / width, y: (square[1] - y0) / width, side: (square[2] - square[0]) / width };
    return { image, whole: { image: whole, frame } };
  }
}

/** Nothing said for certain of an image. */
function unsaid({ width, height }: RenderedImage): Mask {
  return { width, height, data: new Uint8Array(width * height).fill(128) };
}

/** `known`, open again along the strokes that keep what it ruled out, with room for the figure around each. */
function overKnown(known: Mask, strokes: readonly Stroke[]): Mask {
  const kept = strokes.filter(({ keep }) => keep);
  if (kept.length === 0) return known;
  const { width, height } = known;
  const data = known.data.slice();
  for (const { points, radius } of kept) {
    const reach = radius * 3;
    for (let at = 0; at + 1 < points.length; at += 2) {
      const [px, py] = [points[at]!, points[at + 1]!];
      for (let y = Math.max(0, Math.floor(py - reach)); y <= Math.min(height - 1, py + reach); y++) {
        for (let x = Math.max(0, Math.floor(px - reach)); x <= Math.min(width - 1, px + reach); x++) {
          if (data[y * width + x] === 0) data[y * width + x] = 128;
        }
      }
    }
  }
  return { width, height, data };
}
