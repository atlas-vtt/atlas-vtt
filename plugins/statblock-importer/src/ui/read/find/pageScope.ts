import { flattenSearchHits, type BookSearchResult } from '../../../read/searchModel';

/**
 * The search held to the pages in view (F), or to none (`null`): the whole book, as Ctrl/Cmd+F searches it. Held, no
 * results list opens and only text matches on those pages are kept, so Enter and the field's count walk those alone.
 */
export type PageScope = readonly number[] | null;

export function withinPages(result: BookSearchResult, pages: PageScope): BookSearchResult {
  if (pages === null) return result;
  const textPages = result.textPages.filter((group) => pages.includes(group.page));
  return {
    ...result,
    page: null,
    statblocks: [],
    contents: [],
    headings: [],
    textPages,
    textCount: textPages.reduce((sum, group) => sum + group.count, 0),
    flat: flattenSearchHits(null, [], [], [], textPages),
  };
}
