import { ringCrop } from '../../scanJob/book/ringCrop';
import type { TokenRing } from '../../atlas/tokenRing';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { placeAsked } from '../cutChoice';
import type { Place } from '../figure/pointedFigure';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { PageBitmap } from '../../worker/protocol';
import { constrainedDevice } from '../figure/deviceBudget';
import type { CutClient } from './CutClient';
import type { CutAnswer, CutRequest, CutWish, TokenPictures } from './cutProtocol';
import { pixelsOf } from './figurePixels';
import { frameAt, type FrameFinder, type FrameOptions } from './frameAt';
import { placeOf, pointKey, SIDE, squareKey, within, type PagePlace } from './squarePlace';
import { strokesOn } from './strokePath';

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

/** A worker that goes this often between being told and being asked is not merely let go. */
const TRIES = 3;

let openings = 0;

/** The figures of a book's squares (`Crop.cut`), cut from what its pages say of them. */
export class CutOuts implements FrameFinder {
  /** One worker cuts for every open book, and a book opened again counts its layers' changes anew: each opening has names of its own. */
  private readonly opening = ++openings;
  /** Pages under way to the worker, by the name of their art: a figure asked for twice at once is read once. */
  private readonly handing = new Map<string, Promise<unknown>>();

  constructor(
    private readonly document: Pick<PdfDocument, 'pageArt' | 'pageSize' | 'renderRevision' | 'imageDraws'>,
    private readonly client: Pick<CutClient, 'ask'> & Partial<Pick<CutClient, 'warm' | 'wake' | 'needsWake' | 'point'>>,
  ) {}

  /** Pre-warms the cut worker and its shaders when the token tool opens. */
  warm(): void {
    this.client.warm?.();
  }

  /** True when the cut worker went idle and should re-warm once on the next pointer return over a page. */
  needsWake(): boolean {
    return this.client.needsWake?.() ?? false;
  }

  /** Re-warms the cut worker once after an idle shutdown so the next cut does not feel cold. */
  wake(): void {
    this.client.wake?.();
  }

  /** The figure of `crop`; `null` where none was found, and the square stays as printed. */
  figure(crop: Crop): Promise<PageFigure | null> {
    return this.steady(crop.page, () => this.figureNow(crop));
  }

  private async figureNow(crop: Crop): Promise<PageFigure | null> {
    const place = this.place(crop);
    const answer = await this.asked(crop, place, { kind: 'figure', area: place.area });
    if (answer.kind !== 'figure' || !answer.figure) return null;
    return answer.outline !== undefined ? { bitmap: answer.figure, area: place.area, outline: answer.outline } : { bitmap: answer.figure, area: place.area };
  }

  /** The pictures Atlas makes a token of `crop` from, its square `side` pixels wide; `null` where no figure was found. */
  token(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    return this.steady(crop.page, () => this.tokenNow(crop, ring, side));
  }

  private async tokenNow(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    const place = this.place(crop);
    const square = ring ? ringCrop(crop.rect, ring) : crop.rect;
    const answer = await this.asked(crop, place, { kind: 'token', square: within(square, place), side });
    return answer.kind === 'token' ? answer.pictures : null;
  }

  /**
   * The same in as fine pixels as a token keeps: the figure is looked for at the size it was shown and corrected at, so it
   * is the one the user saw, and then cut from a finer picture of its page.
   */
  fineToken(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    return this.steady(crop.page, () => this.fineTokenNow(crop, ring, side));
  }

  private async fineTokenNow(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    // On constrained mobile WebViews (~300–400 MB page limit), skip 2x upsampling to avoid 4x transient RGBA/matte spikes.
    if (constrainedDevice()) return this.tokenNow(crop, ring, side);
    const place = this.place(crop);
    const uncorrected = (crop.cut?.marks?.length ?? 0) === 0;
    // The art alone does for a figure taken whole: where one of several is meant, their edge is settled by the page.
    const found = await this.asked(crop, place, { kind: 'find' }, uncorrected && !crop.cut?.at);
    if (found.kind !== 'found' || found.side === null) return null;
    const finer = Math.min(MOST_FINER, SIDE / found.side);
    const { pageArt } = this.document;
    if (finer >= WORTH_FINER && pageArt) {
      const fine: PagePlace = { area: place.area, scale: place.scale * finer };
      try {
        const art = await pageArt.call(this.document, crop.page, fine.area, crop.rect, fine.scale, uncorrected && !found.part);
        const { key, strokes } = this.request(crop, place);
        const square = within(ring ? ringCrop(crop.rect, ring) : crop.rect, fine);
        const answer = await this.client.ask({ ...this.request(crop, fine), wish: { kind: 'token', square, side }, from: { art, framed: within(crop.rect, fine), finer: { key, strokes } } }, pixelsOf(art));
        if (answer.kind === 'token' && answer.pictures) return answer.pictures;
      } catch {
        // Fall back to the 1024 px cut if finer page rendering or settling fails (e.g. tight memory).
      }
    }
    return this.tokenNow(crop, ring, side);
  }

  /** What the figure of the square found is, is known then, and found again by the same place alone: a cut that names it (`CutChoice.at`) is of that figure, also where its square is moved a little. */
  frameAt(page: number, at: Place, signal?: AbortSignal, { turn = 0, told = false }: FrameOptions = {}): Promise<Rect | null> {
    const { client } = this;
    const { x, y } = placeAsked(at);
    return this.steady(page, async () => {
      signal?.throwIfAborted();
      return frameAt(this.document, { key: this.pageKey(page), page, at: { x, y }, turn, told }, (request) => client.point?.(request) ?? Promise.resolve({ kind: 'nothing' }), signal);
    });
  }

  /** What `make` answers of a page that showed the same all the while: with another layer of its PDF on, it is made anew. */
  private async steady<T>(page: number, make: () => Promise<T>): Promise<T> {
    for (;;) {
      const shown = this.pageKey(page);
      try {
        const made = await make();
        if (this.pageKey(page) === shown) return made;
      } catch (error: unknown) {
        if (this.pageKey(page) === shown) throw error;
      }
    }
  }

  private pageKey(page: number): string {
    // The page shows otherwise with other layers of its PDF on.
    return `${this.opening}|${this.document.renderRevision?.() ?? 0}|${page}`;
  }

  private place(crop: Crop): PagePlace {
    return placeOf(crop.rect, this.document.pageSize(crop.page));
  }

  /** What names the figure of `crop`, and its strokes in the pixels of `place`. */
  private request({ page, rect, cut }: Crop, place: PagePlace): Pick<CutRequest, 'key' | 'strokes' | 'pointed'> {
    const key = this.pageKey(page);
    const { at, marks = [] } = cut ?? {};
    return { key: squareKey(key, rect, at), strokes: strokesOn(marks, place), ...(at ? { pointed: { key: pointKey(key, at), rect, area: place.area } } : {}) };
  }

  /** The answer for `crop`, whose page is read only where the worker does not have its art any more. */
  private async asked(crop: Crop, place: PagePlace, wish: CutWish, onlyArt = false): Promise<CutAnswer> {
    const request = { ...this.request(crop, place), wish };
    // A page that could not be read is told to whoever asked for it; another tries for itself.
    await this.handing.get(request.key)?.catch(() => undefined);
    const kept = await this.client.ask(request);
    if (kept.kind !== 'gone') return kept;
    if (this.handing.has(request.key)) return this.asked(crop, place, wish, onlyArt);
    const answer = this.handed(crop, place, request, onlyArt, kept.pointed ?? false);
    this.handing.set(request.key, answer);
    return answer.finally(() => this.handing.delete(request.key));
  }

  /** The answer once the worker was handed the page, and told first what lies at the place pointed at where that is `unknown` to it: it may have been let go, or have let go of it, at any time. */
  private async handed(crop: Crop, place: PagePlace, { pointed, ...request }: CutRequest, onlyArt: boolean, unknown: boolean): Promise<CutAnswer> {
    const { page, rect, cut } = crop;
    const { document } = this;
    if (!document.pageArt) throw new Error('This book cuts nothing out.');
    for (let tries = 0; tries < TRIES; tries++) {
      // With nothing there, the square alone says what is meant.
      const named = pointed && cut?.at && (!unknown || await this.frameAt(page, cut.at, undefined, cut.at)) ? { pointed } : {};
      const art = await document.pageArt(page, place.area, rect, place.scale, onlyArt);
      const answer = await this.client.ask({ ...request, ...named, from: { art, framed: within(rect, place), ...(onlyArt ? { onlyArt: true } : {}) } }, pixelsOf(art));
      if (answer.kind !== 'gone') return answer;
      unknown = true;
    }
    throw new Error('The figure cutter was let go again and again.');
  }
}
