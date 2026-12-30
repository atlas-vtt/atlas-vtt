import { ringCrop } from '../../scanJob/book/ringCrop';
import type { TokenRing } from '../../atlas/tokenRing';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { PageBitmap } from '../../worker/protocol';
import type { CutClient } from './CutClient';
import type { CutAnswer, CutWish, TokenPictures } from './cutProtocol';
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

/** How far around the square a figure is followed, by the square's side: past it a token shows nothing (`WholeArt.frame`). */
const AROUND = 0.6;
/** The art's longer side in pixels: what Atlas keeps of a token's whole art. */
const SIDE = 1024;

interface PagePlace {
  readonly area: Rect;
  /** Pixels per page point. */
  readonly scale: number;
}

/** The part of its page a square's figure is followed on. */
export function figureArea(rect: Rect, page: { readonly width: number; readonly height: number }): Rect {
  const more = (rect[2] - rect[0]) * AROUND;
  return [Math.max(0, rect[0] - more), Math.max(0, rect[1] - more), Math.min(page.width, rect[2] + more), Math.min(page.height, rect[3] + more)];
}

function placeOf({ rect }: Crop, page: { readonly width: number; readonly height: number }): PagePlace {
  const area = figureArea(rect, page);
  return { area, scale: SIDE / Math.max(1, area[2] - area[0], area[3] - area[1]) };
}

const within = ([x0, y0, x1, y1]: Rect, { area, scale }: PagePlace): Rect => [(x0 - area[0]) * scale, (y0 - area[1]) * scale, (x1 - area[0]) * scale, (y1 - area[1]) * scale];

/** The figures of a book's squares (`Crop.cut`), cut from what its pages say of them. */
export class CutOuts {
  /** Pages under way to the worker, by the name of their art: a figure asked for twice at once is read once. */
  private readonly handing = new Map<string, Promise<unknown>>();

  constructor(private readonly document: Pick<PdfDocument, 'info' | 'pageArt' | 'pageSize' | 'renderRevision'>, private readonly client: Pick<CutClient, 'ask'> & Partial<Pick<CutClient, 'warm'>>) {}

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
    const answer = await this.asked(crop, place, { kind: 'token', square: within(ring ? ringCrop(crop.rect, ring) : crop.rect, place), side });
    return answer.kind === 'token' ? answer.pictures : null;
  }

  private place(crop: Crop): PagePlace {
    return placeOf(crop, this.document.pageSize(crop.page));
  }

  /** The answer for `crop`, whose page is read only where the worker does not have its art any more. */
  private async asked(crop: Crop, place: PagePlace, wish: CutWish): Promise<CutAnswer> {
    const { document } = this;
    const { area, scale } = place;
    const request = {
      // The page shows otherwise with other layers of its PDF on.
      key: `${document.info.sha256}|${document.renderRevision?.() ?? 0}|${crop.page}|${crop.rect.map((each) => each.toFixed(2)).join(',')}`,
      strokes: (crop.cut?.marks ?? []).map(({ keep, radius, points }) => ({ keep, radius: radius * scale, points: strokePath(points.map((each, at) => (each - area[at % 2]!) * scale), radius * scale) })),
      wish,
    };
    // A page that could not be read is told to whoever asked for it; another tries for itself.
    await this.handing.get(request.key)?.catch(() => undefined);
    const kept = await this.client.ask(request);
    if (kept.kind !== 'gone') return kept;
    if (this.handing.has(request.key)) return this.asked(crop, place, wish);
    const { pageArt } = document;
    if (!pageArt) throw new Error('This book cuts nothing out.');
    const answer = pageArt.call(document, crop.page, area, crop.rect, scale).then((art) => this.client.ask({ ...request, from: { art, framed: within(crop.rect, place) } }, pixelsOf(art)));
    this.handing.set(request.key, answer);
    return answer.finally(() => this.handing.delete(request.key));
  }
}
