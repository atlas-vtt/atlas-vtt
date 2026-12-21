import { t } from '../../../i18n';
import type { PageNumbers } from '../../../read/pageNumbers';

/**
 * How the search names a page, in the one place its rows take it from: by the book's printed numbers when known,
 * otherwise by its place in the file, counted from one.
 */

function labelOf(page: number, numbers?: PageNumbers): string {
  return numbers ? numbers.label(page) : String(page + 1);
}

/** Beside a result: "p. 17". */
export function pageShort(page: number, numbers?: PageNumbers): string {
  return t('book.find.page', { page: labelOf(page, numbers) });
}

/** Over the lines of a page: "Page 17". */
export function pageLong(page: number, numbers?: PageNumbers): string {
  return t('book.pageLabel', { page: labelOf(page, numbers) });
}

/** Over several pages, first to last: "Pages 17–18"; one page as `pageLong` names it. */
export function pagesLong(pages: readonly number[], numbers?: PageNumbers): string {
  const first = pages[0] ?? 0;
  const last = pages.at(-1) ?? first;
  if (first === last) return pageLong(first, numbers);
  return t('book.find.onPages', { first: labelOf(first, numbers), last: labelOf(last, numbers) });
}
