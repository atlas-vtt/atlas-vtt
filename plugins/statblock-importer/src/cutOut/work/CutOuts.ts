import { ringCrop } from '../../scanJob/book/ringCrop';
import type { TokenRing } from '../../atlas/tokenRing';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { PageBitmap } from '../../worker/protocol';
import type { CutClient } from './CutClient';
import type { CutAnswer, CutWish, TokenPictures } from './cutProtocol';
import { pixelsOf } from './figurePixels';

/** A figure as it lies on its page. */
export interface PageFigure {
  /** Clear around the figure; its holder closes it. */
  readonly bitmap: PageBitmap;
  /** The part of the page it covers, in page points. */
  readonly area: Rect;
}

/** How far around the square a figure is followed, by the square's side: past it a token shows nothing (`WholeArt.frame`). */
const AROUND = 0.6;
/** The art's longer side in pixels: what Atlas keeps of a token's whole art. */
const SIDE = 1024;

interface Place {
  readonly area: Rect;
  /** Pixels per page point. */
  readonly scale: number;
}

function placeOf({ rect }: Crop, page: { readonly width: number; readonly height: number }): Place {
  const more = (rect[2] - rect[0]) * AROUND;
  const area: Rect = [Math.max(0, rect[0] - more), Math.max(0, rect[1] - more), Math.min(page.width, rect[2] + more), Math.min(page.height, rect[3] + more)];
  return { area, scale: SIDE / Math.max(1, area[2] - area[0], area[3] - area[1]) };
}

const within = ([x0, y0, x1, y1]: Rect, { area, scale }: Place): Rect => [(x0 - area[0]) * scale, (y0 - area[1]) * scale, (x1 - area[0]) * scale, (y1 - area[1]) * scale];

/** The figures of a book's squares (`Crop.cut`), cut from what its pages say of them. */
export class CutOuts {
  constructor(private readonly document: Pick<PdfDocument, 'info' | 'pageArt' | 'pageSize' | 'renderRevision'>, private readonly client: Pick<CutClient, 'ask'>) {}

  /** The figure of `crop`; `null` where none was found, and the square stays as printed. */
  async figure(crop: Crop): Promise<PageFigure | null> {
    const place = this.place(crop);
    const answer = await this.asked(crop, place, { kind: 'figure' });
    return answer.kind === 'figure' && answer.figure ? { bitmap: answer.figure, area: place.area } : null;
  }

  /** The pictures Atlas makes a token of `crop` from, its square `side` pixels wide; `null` where no figure was found. */
  async token(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    const place = this.place(crop);
    const answer = await this.asked(crop, place, { kind: 'token', square: within(ring ? ringCrop(crop.rect, ring) : crop.rect, place), side });
    return answer.kind === 'token' ? answer.pictures : null;
  }

  private place(crop: Crop): Place {
    return placeOf(crop, this.document.pageSize(crop.page));
  }

  /** The answer for `crop`, whose page is read only where the worker does not have its art any more. */
  private async asked(crop: Crop, place: Place, wish: CutWish): Promise<CutAnswer> {
    const { document } = this;
    const { area, scale } = place;
    const request = {
      // The page shows otherwise with other layers of its PDF on.
      key: `${document.info.sha256}|${document.renderRevision?.() ?? 0}|${crop.page}|${crop.rect.map((each) => each.toFixed(2)).join(',')}`,
      strokes: (crop.cut?.marks ?? []).map(({ keep, radius, points }) => ({ keep, radius: radius * scale, points: points.map((each, at) => (each - area[at % 2]!) * scale) })),
      wish,
    };
    const kept = await this.client.ask(request);
    if (kept.kind !== 'gone') return kept;
    if (!document.pageArt) throw new Error('This book cuts nothing out.');
    const art = await document.pageArt(crop.page, area, crop.rect, scale);
    return this.client.ask({ ...request, from: { art, framed: within(crop.rect, place) } }, pixelsOf(art));
  }
}
