import type { PdfDocument } from '../book/pdfDocument';
import { rectHeight, rectWidth, type Rect } from '../geometry/rect';
import { pagePictures, pictureAt } from '../read/pagePictures';
import type { PagePoint } from '../read/spreads';

/** Finds the square a click on a page stands for. */
export interface FrameFinder {
  /** The square around the creature at `at`, in page points; `null` where nothing is there. */
  readonly frameAt: (page: number, at: PagePoint, signal: AbortSignal) => Promise<Rect | null>;
}

/** A picture this many times as high as it is wide is a tall figure: its token shows head and shoulders. */
const TALL = 1.35;
/** Room around a whole figure, by its longer side. */
const ROOM = 1.04;

/** The square a token shows of a picture at `rect`, kept on its page. Pure. */
export function squareOf(rect: Rect, page: { readonly width: number; readonly height: number }): Rect {
  const [width, height] = [rectWidth(rect), rectHeight(rect)];
  const tall = height > width * TALL;
  const side = Math.min(tall ? width : Math.max(width, height) * ROOM, page.width, page.height);
  const kept = (at: number, room: number): number => Math.min(Math.max(0, at), room - side);
  const left = kept((rect[0] + rect[2] - side) / 2, page.width);
  const top = kept(tall ? rect[1] : (rect[1] + rect[3] - side) / 2, page.height);
  return [left, top, left + side, top + side];
}

/** Squares around the pictures a page draws by themselves, by the box each shows in: none in a painted or flattened page. */
export function storedFrames(document: Pick<PdfDocument, 'imageDraws' | 'pageSize'>): FrameFinder {
  return {
    frameAt: async (page, at) => {
      const draws = await document.imageDraws?.(page);
      const size = document.pageSize(page);
      const picture = draws && pictureAt(pagePictures(draws, size).pictures, at);
      return picture ? squareOf(picture.rect, size) : null;
    },
  };
}
