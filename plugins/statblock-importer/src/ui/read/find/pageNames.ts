import { t } from '../../../i18n';

/**
 * How the search names a page, in the one place its rows take it from: by its place in the file, counted from one.
 * A book's printed numbers come in here once the reader knows them.
 */

/** Beside a result: "p. 17". */
export function pageShort(page: number): string {
  return t('book.find.page', { page: page + 1 });
}

/** Over the lines of a page: "Page 17". */
export function pageLong(page: number): string {
  return t('book.pageLabel', { page: page + 1 });
}
