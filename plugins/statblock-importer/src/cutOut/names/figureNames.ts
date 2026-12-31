import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { viewOf, viewPages } from '../../read/spreads';

export interface FigureNames {
  nameFor(page: number, rect: Rect): Promise<string | null>;
}

/** Names are optional. A closed document or unreadable page must leave the token's original name intact. */
export function figureNames(document: Pick<PdfDocument, 'info' | 'figureName'>, firstPagePaired = false): FigureNames {
  const paging = { layout: 'spread', firstPagePaired } as const;
  return {
    async nameFor(page, rect) {
      if (!document.info.mayExtract || !document.figureName) return null;
      const spread = viewPages(viewOf(page, paging), document.info.pageCount, paging);
      if (!spread.includes(page)) return null;
      const facing = spread.find((index) => index !== page) ?? null;
      try {
        return await document.figureName(page, rect, facing);
      } catch {
        return null;
      }
    },
  };
}
