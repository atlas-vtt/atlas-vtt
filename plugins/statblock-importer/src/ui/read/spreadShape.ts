import type { PageSize, PdfDocument } from '../../book/pdfDocument';
import type { PanelShape } from '../../panels/panelShape';
import { croppedPageSize, NO_CROP, type CropInsets } from '../../read/pageCrop';
import type { PageLayout } from '../../read/spreads';

/**
 * CSS pixels between the two pages at the size that fits; it zooms with them, so the spread only scales. None: two
 * pages of a bound book meet, and their gutters (`_spine.scss`) draw the spine.
 */
export const SPINE = 0;

/** The size of the book's largest page in each direction (trimmed by `crop` when active): every slot of its spreads has it. */
export function largestPage(book: Pick<PdfDocument, 'pageSize'>, pageCount: number, crop: CropInsets = NO_CROP): PageSize {
  let width = 0;
  let height = 0;
  for (let page = 0; page < pageCount; page++) {
    const size = book.pageSize(page);
    width = Math.max(width, size.width);
    height = Math.max(height, size.height);
  }
  return croppedPageSize({ width, height }, crop);
}

/** The shape of what `SpreadView` lays out at the size that fits: one slot, or two and the spine. Null for a book with no pages. */
export function spreadShape(largest: PageSize, layout: PageLayout): PanelShape | null {
  if (largest.width <= 0 || largest.height <= 0) return null;
  return layout === 'spread' ? { ratio: (2 * largest.width) / largest.height, gap: SPINE } : { ratio: largest.width / largest.height, gap: 0 };
}
