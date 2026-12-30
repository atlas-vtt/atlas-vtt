import { ringCrop } from '../../scanJob/book/ringCrop';
import type { TokenRing } from '../../atlas/tokenRing';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { PageBitmap } from '../../worker/protocol';
import type { CutClient } from './CutClient';
import type { CutAnswer, CutRequest, CutWish, TokenPictures } from './cutProtocol';
import { pixelsOf } from './figurePixels';
import { frameAt } from './frameAt';
import { PointedSquares } from './PointedSquares';
import { placeOf, SIDE, squareKey, within, type PagePlace } from './squarePlace';
import { strokePath } from './strokePath';

/** A figure as it lies on its page. */
export interface PageFigure {
  /** Clear around the figure; its holder closes it. */
  readonly bitmap: PageBitmap;
  /** The part of the page it covers, in page points. */
  readonly area: Rect;
  /** Its SVG outline in page points when pre-traced in the cut worker. */
  readonly outline?: string;
}

/** A figure is cut from art at most this much finer than it was found in: few books hold more, and memory grows by the square. */
const MOST_FINER = 2;
/** Less finer than this shows no difference. */
const WORTH_FINER = 1.15;

let openings = 0;

/** The figures of a book's squares (`Crop.cut`), cut from what its pages say of them. */
export class CutOuts {
  /** One worker cuts for every open book, and a book opened again counts its layers' changes anew: each opening has names of its own. */
  private readonly opening = ++openings;
  /** Pages under way to the worker, by the name of their art: a figure asked for twice at once is read once. */
  private readonly handing = new Map<string, Promise<unknown>>();
  private readonly pointed = new PointedSquares();

  constructor(private readonly document: Pick<PdfDocument, 'pageArt' | 'pageSize' | 'renderRevision' | 'imageDraws'>, private readonly client: Pick<CutClient, 'ask'> & Partial<Pick<CutClient, 'warm' | 'point'>>) {}

  /** Pre-warms the cut worker and its shaders when the token tool opens. */
  warm(): void {
    this.client.warm?.();
  }

  /** The figure of `crop`; `null` where none was found, and the square stays as printed. */
  async figure(crop: Crop): Promise<PageFigure | null> {
    const place = this.place(crop);
    const answer = await this.asked(crop, place, { kind: 'figure', area: place.area });
    if (answer.kind !== 'figure' || !answer.figure) return null;
    return answer.outline !== undefined ? { bitmap: answer.figure, area: place.area, outline: answer.outline } : { bitmap: answer.figure, area: place.area };
  }

  /** The pictures Atlas makes a token of `crop` from, its square `side` pixels wide; `null` where no figure was found. */
  async token(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    const place = this.place(crop);
    const square = ring ? ringCrop(crop.rect, ring) : crop.rect;
    const answer = await this.asked(crop, place, { kind: 'token', square: within(square, place), side });
    return answer.kind === 'token' ? answer.pictures : null;
  }

  /**
   * The same in as fine pixels as a token keeps: the figure is looked for at the size it was shown and corrected at, so it
   * is the one the user saw, and then cut from a finer picture of its page.
   */
  async fineToken(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    const place = this.place(crop);
    const found = await this.asked(crop, place, { kind: 'find' });
    if (found.kind !== 'found' || found.side === null) return null;
    const finer = Math.min(MOST_FINER, SIDE / found.side);
    const { pageArt } = this.document;
    if (finer >= WORTH_FINER && pageArt) {
      const fine: PagePlace = { area: place.area, scale: place.scale * finer };
      const art = await pageArt.call(this.document, crop.page, fine.area, crop.rect, fine.scale);
      const { key, strokes } = this.request(crop, place);
      const square = within(ring ? ringCrop(crop.rect, ring) : crop.rect, fine);
      const answer = await this.client.ask({ ...this.request(crop, fine), wish: { kind: 'token', square, side }, from: { art, framed: within(crop.rect, fine), finer: { key, strokes } } }, pixelsOf(art));
      if (answer.kind === 'token' && answer.pictures) return answer.pictures;
    }
    return this.token(crop, ring, side);
  }

  /**
   * The square for the token of the creature at a place of a page, in page points; `null` where there is none (print, empty
   * paper). The figure of that square is known then, also where it is moved a little. `turn`: how often the same place was
   * asked before in a row, for the next of what may be meant: the whole creature, another reading of it, one of a group.
   */
  async frameAt(page: number, at: { readonly x: number; readonly y: number }, signal?: AbortSignal, turn = 0): Promise<Rect | null> {
    signal?.throwIfAborted();
    const { client } = this;
    const key = this.pageKey(page);
    const square = await frameAt(this.document, { key, page, at, turn }, (request) => client.point?.(request) ?? Promise.resolve({ kind: 'nothing' }), signal);
    if (square) this.pointed.keep(key, square);
    return square;
  }

  private pageKey(page: number): string {
    // The page shows otherwise with other layers of its PDF on.
    return `${this.opening}|${this.document.renderRevision?.() ?? 0}|${page}`;
  }

  private place(crop: Crop): PagePlace {
    return placeOf(crop.rect, this.document.pageSize(crop.page));
  }

  /** What names the art of `crop`, and its strokes in the pixels of `place`. */
  private request(crop: Crop, { area, scale }: PagePlace): Pick<CutRequest, 'key' | 'strokes'> {
    const size = [(area[2] - area[0]) * scale, (area[3] - area[1]) * scale] as const;
    return {
      key: squareKey(this.pageKey(crop.page), crop.rect),
      strokes: (crop.cut?.marks ?? []).map(({ keep, radius, points }) => ({ keep, radius: radius * scale, points: strokePath(points.map((each, at) => (each - area[at % 2]!) * scale), radius * scale, size) })),
    };
  }

  /** The square `crop` was moved from, where a creature was pointed at. */
  private like(crop: Crop, { area }: PagePlace): Pick<NonNullable<CutRequest['from']>, 'like'> {
    const key = this.pageKey(crop.page);
    const near = this.pointed.near(key, crop.rect);
    return near ? { like: { key: squareKey(key, near), area: within(area, placeOf(near, this.document.pageSize(crop.page))) } } : {};
  }

  /** The answer for `crop`, whose page is read only where the worker does not have its art any more. */
  private async asked(crop: Crop, place: PagePlace, wish: CutWish): Promise<CutAnswer> {
    const { document } = this;
    const request = { ...this.request(crop, place), wish };
    // A page that could not be read is told to whoever asked for it; another tries for itself.
    await this.handing.get(request.key)?.catch(() => undefined);
    const kept = await this.client.ask(request);
    if (kept.kind !== 'gone') return kept;
    if (this.handing.has(request.key)) return this.asked(crop, place, wish);
    const { pageArt } = document;
    if (!pageArt) throw new Error('This book cuts nothing out.');
    const answer = pageArt.call(document, crop.page, place.area, crop.rect, place.scale).then((art) => this.client.ask({ ...request, from: { art, framed: within(crop.rect, place), ...this.like(crop, place) } }, pixelsOf(art)));
    this.handing.set(request.key, answer);
    return answer.finally(() => this.handing.delete(request.key));
  }
}
