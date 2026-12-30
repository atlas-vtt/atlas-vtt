import { ringCrop } from '../../scanJob/book/ringCrop';
import type { TokenRing } from '../../atlas/tokenRing';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { PageBitmap } from '../../worker/protocol';
import { constrainedDevice } from '../figure/deviceBudget';
import type { CutClient } from './CutClient';
import type { CutAnswer, CutRequest, CutWish, TokenPictures } from './cutProtocol';
import { pixelsOf } from './figurePixels';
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

/**
 * How far beyond the square a figure is followed, by the square's side: a square is drawn around a head or a bust, and the
 * body goes on below it. All of it is less than the three token diameters a token's whole art may be long.
 */
const BESIDE = 0.6;
const BELOW = 1.4;
/** The square's side in the pixels of the art a figure is looked for in, and the most its area may be long. */
const SQUARE = 512;
const LONGEST = 1536;
/** The longer side in pixels of a token's whole art as Atlas keeps it. */
const SIDE = 1024;
/** A figure is cut from art at most this much finer than it was found in: few books hold more, and memory grows by the square. */
const MOST_FINER = 2;
/** Less finer than this shows no difference. */
const WORTH_FINER = 1.15;

interface PagePlace {
  readonly area: Rect;
  /** Pixels per page point. */
  readonly scale: number;
}

/** The part of its page a square's figure is followed on. */
export function figureArea(rect: Rect, page: { readonly width: number; readonly height: number }): Rect {
  const side = rect[2] - rect[0];
  const beside = side * BESIDE;
  return [Math.max(0, rect[0] - beside), Math.max(0, rect[1] - beside), Math.min(page.width, rect[2] + beside), Math.min(page.height, rect[3] + side * BELOW)];
}

function placeOf({ rect }: Crop, page: { readonly width: number; readonly height: number }): PagePlace {
  const area = figureArea(rect, page);
  return { area, scale: Math.min(SQUARE / Math.max(1, rect[2] - rect[0]), LONGEST / Math.max(1, area[2] - area[0], area[3] - area[1])) };
}

const within = ([x0, y0, x1, y1]: Rect, { area, scale }: PagePlace): Rect => [(x0 - area[0]) * scale, (y0 - area[1]) * scale, (x1 - area[0]) * scale, (y1 - area[1]) * scale];

let openings = 0;

/** The figures of a book's squares (`Crop.cut`), cut from what its pages say of them. */
export class CutOuts {
  /** One worker cuts for every open book, and a book opened again counts its layers' changes anew: each opening has names of its own. */
  private readonly opening = ++openings;
  /** Pages under way to the worker, by the name of their art: a figure asked for twice at once is read once. */
  private readonly handing = new Map<string, Promise<unknown>>();

  constructor(
    private readonly document: Pick<PdfDocument, 'pageArt' | 'pageSize' | 'renderRevision'>,
    private readonly client: Pick<CutClient, 'ask'> & Partial<Pick<CutClient, 'warm' | 'wake' | 'needsWake'>>,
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
    // On constrained mobile WebViews (~300–400 MB page limit), skip 2x upsampling to avoid 4x transient RGBA/matte spikes.
    if (constrainedDevice()) return this.token(crop, ring, side);
    const place = this.place(crop);
    const uncorrected = (crop.cut?.marks?.length ?? 0) === 0;
    const found = await this.asked(crop, place, { kind: 'find' }, uncorrected);
    if (found.kind !== 'found' || found.side === null) return null;
    const finer = Math.min(MOST_FINER, SIDE / found.side);
    const { pageArt } = this.document;
    if (finer >= WORTH_FINER && pageArt) {
      const fine: PagePlace = { area: place.area, scale: place.scale * finer };
      try {
        const art = await pageArt.call(this.document, crop.page, fine.area, crop.rect, fine.scale, uncorrected);
        const { key, strokes } = this.request(crop, place);
        const square = within(ring ? ringCrop(crop.rect, ring) : crop.rect, fine);
        const answer = await this.client.ask({ ...this.request(crop, fine), wish: { kind: 'token', square, side }, from: { art, framed: within(crop.rect, fine), finer: { key, strokes } } }, pixelsOf(art));
        if (answer.kind === 'token' && answer.pictures) return answer.pictures;
      } catch {
        // Fall back to the 1024 px cut if finer page rendering or settling fails (e.g. tight memory).
      }
    }
    return this.token(crop, ring, side);
  }

  private place(crop: Crop): PagePlace {
    return placeOf(crop, this.document.pageSize(crop.page));
  }

  /** What names the art of `crop`, and its strokes in the pixels of `place`. */
  private request(crop: Crop, { area, scale }: PagePlace): Pick<CutRequest, 'key' | 'strokes'> {
    const size = [(area[2] - area[0]) * scale, (area[3] - area[1]) * scale] as const;
    return {
      // The page shows otherwise with other layers of its PDF on.
      key: `${this.opening}|${this.document.renderRevision?.() ?? 0}|${crop.page}|${crop.rect.map((each) => each.toFixed(2)).join(',')}`,
      strokes: (crop.cut?.marks ?? []).map(({ keep, radius, points }) => ({ keep, radius: radius * scale, points: strokePath(points.map((each, at) => (each - area[at % 2]!) * scale), radius * scale, size) })),
    };
  }

  /** The answer for `crop`, whose page is read only where the worker does not have its art any more. */
  private async asked(crop: Crop, place: PagePlace, wish: CutWish, onlyArt = false): Promise<CutAnswer> {
    const { document } = this;
    const request = { ...this.request(crop, place), wish };
    // A page that could not be read is told to whoever asked for it; another tries for itself.
    await this.handing.get(request.key)?.catch(() => undefined);
    const kept = await this.client.ask(request);
    if (kept.kind !== 'gone') return kept;
    if (this.handing.has(request.key)) return this.asked(crop, place, wish, onlyArt);
    const { pageArt } = document;
    if (!pageArt) throw new Error('This book cuts nothing out.');
    const answer = pageArt.call(document, crop.page, place.area, crop.rect, place.scale, onlyArt).then((art) => this.client.ask({ ...request, from: { art, framed: within(crop.rect, place), ...(onlyArt ? { onlyArt: true } : {}) } }, pixelsOf(art)));
    this.handing.set(request.key, answer);
    return answer.finally(() => this.handing.delete(request.key));
  }
}
