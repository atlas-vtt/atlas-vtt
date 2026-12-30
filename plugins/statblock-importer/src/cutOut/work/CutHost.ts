import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { PageBitmap } from '../../worker/protocol';
import type { Mask, PageArt, SettleEdges } from '../cutOut';
import type { PreparedFigure } from '../figure/figureFinder';
import type { CutAnswer, CutRequest, Stroke, TokenPictures } from './cutProtocol';
import { boundsOf, corrected, maskOf } from './figurePixels';

/** The steps a cut takes, and how its pixels leave the worker. */
export interface CutSteps {
  /** The figure framed in an image, looked for when it is first asked for; a stroke of the user's wins where it was made. */
  readonly prepare: (bare: RenderedImage, framed: Rect, print: readonly Rect[]) => PreparedFigure;
  /** A figure placed on paper, by its page alone; `null` where it must be looked for. */
  readonly paper: (bare: RenderedImage, known: Mask) => RenderedImage | null;
  readonly settle: SettleEdges;
  readonly toBitmap: (image: RenderedImage) => Promise<PageBitmap>;
  /** `square` of the image, `side` pixels wide, or the whole of it as it is, as a picture's bytes; clear where the image ends. */
  readonly encode: (image: RenderedImage, square: Rect, side: number) => Promise<ArrayBuffer>;
}

/** Art kept for corrections: some 15 MB each at the size tokens are cut at. */
const KEPT = 4;
/** A figure of less than this share of the square framed is a speck, not what the user framed. */
const LEAST_SHARE = 0.01;
/** How far around a stroke that keeps, by its radius, the page's word is open again: the figure is wider than the stroke. */
const OPEN_AROUND = 3;
/** The share of a stroke's radius that is certain; towards its rim the edge finds its own way. */
const CERTAIN = 0.7;

interface Held {
  readonly art: PageArt;
  readonly framed: Rect;
  readonly figure: PreparedFigure;
  /** The figure as the page itself gives it, and its outline, which corrections start from; `null` where it must be looked for. */
  readonly given: { readonly image: RenderedImage; readonly outline: Mask } | null;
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
    const image = art.art ?? (art.source === 'ground' ? this.steps.paper(art.bare, art.known) : null);
    return { art, framed, figure: this.steps.prepare(art.bare, framed, art.print), given: image && { image, outline: maskOf(image) }, last: null };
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

  private async cut({ art: { bare, known }, figure, given }: Held, strokes: readonly Stroke[]): Promise<RenderedImage> {
    const { settle } = this.steps;
    if (given) {
      if (strokes.length === 0) return given.image;
      const steered = await figure.steer(strokes, given.outline);
      return corrected(given.image, given.outline, steered, settle(bare, steered, unsaid(bare), true));
    }
    // A figure its page does not give stands in a painting, also where paper shows around that: its ground is not the paper.
    if (strokes.length === 0) return settle(bare, await figure.mask(), known, true);
    // What the page says for certain is a guess about what the user meant: their strokes come over it.
    return settle(bare, await figure.steer(strokes), overKnown(known, strokes), true);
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

/** `known`, with the middle of each stroke certain as the user said, and open around those that keep what it ruled out. */
function overKnown(known: Mask, strokes: readonly Stroke[]): Mask {
  const { width, height } = known;
  const data = known.data.slice();
  const around = ({ points }: Stroke, reach: number, mark: (at: number) => void): void => {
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
    if (stroke.keep) around(stroke, stroke.radius * OPEN_AROUND, (at) => { if (data[at] === 0) data[at] = 128; });
    around(stroke, stroke.radius * CERTAIN, (at) => { data[at] = stroke.keep ? 255 : 0; });
  }
  return { width, height, data };
}
