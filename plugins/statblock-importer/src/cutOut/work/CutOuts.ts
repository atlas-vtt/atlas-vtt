import { ringCrop } from '../../scanJob/book/ringCrop';
import type { TokenRing } from '../../atlas/tokenRing';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { PageBitmap } from '../../worker/protocol';
import type { CutClient } from './CutClient';
import type { CutAnswer, CutAsk, TokenPictures } from './cutProtocol';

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
  constructor(private readonly document: Pick<PdfDocument, 'pageArt' | 'pageSize'>, private readonly client: () => CutClient) {}

  /** The figure of `crop`; `null` where none was found, and the square stays as printed. */
  async figure(crop: Crop): Promise<PageFigure | null> {
    const place = this.place(crop);
    const answer = await this.asked(crop, place, (ask) => ({ kind: 'again', ...ask }));
    return answer.kind === 'figure' && answer.figure ? { bitmap: answer.figure, area: place.area } : null;
  }

  /** The pictures Atlas makes a token of `crop` from, its square `side` pixels wide; `null` where no figure was found. */
  async token(crop: Crop, ring: TokenRing | null, side: number): Promise<TokenPictures | null> {
    const place = this.place(crop);
    const square = within(ring ? ringCrop(crop.rect, ring) : crop.rect, place);
    const answer = await this.asked(crop, place, (ask) => ({ kind: 'token', square, side, ...ask }));
    return answer.kind === 'token' ? answer.pictures : null;
  }

  private place(crop: Crop): Place {
    return placeOf(crop, this.document.pageSize(crop.page));
  }

  /** The answer for `crop`, whose page is read only where the worker does not have its art any more. */
  private async asked(crop: Crop, place: Place, request: (ask: CutAsk) => Extract<Parameters<CutClient['ask']>[0], { kind: 'again' | 'token' }>): Promise<CutAnswer> {
    const client = this.client();
    const framed = within(crop.rect, place);
    const ask: CutAsk = {
      key: `${crop.page}|${crop.rect.map((each) => each.toFixed(2)).join(',')}`,
      strokes: (crop.cut?.marks ?? []).map(({ keep, radius, points }) => ({ keep, radius: radius * place.scale, points: points.map((each, at) => (each - place.area[at % 2]!) * place.scale) })),
    };
    const first = await client.ask(request(ask));
    if (first.kind !== 'gone') return first;
    if (!this.document.pageArt) throw new Error('This book cuts nothing out.');
    const art = await this.document.pageArt(crop.page, place.area, crop.rect, place.scale);
    const pixels = new Set<ArrayBufferLike>([art.bare.rgba.buffer, art.known.data.buffer, ...(art.art ? [art.art.rgba.buffer] : [])]);
    const cut = await client.ask({ kind: 'cut', art, framed, ...ask }, [...pixels] as ArrayBuffer[]);
    return request(ask).kind === 'again' ? cut : client.ask(request(ask));
  }
}
