import { flattenSearchHits, type BookSearchResult } from '../../../read/searchModel';

/**
 * The search held to the pages in view (F), or to none (`null`): the whole book, as Ctrl/Cmd+F searches it. Held, it
 * keeps of the book's result only what stands on those pages, so the list and its count say nothing of the others.
 */
export type PageScope = readonly number[] | null;

export function withinPages(result: BookSearchResult, pages: PageScope): BookSearchResult {
  if (pages === null) return result;
  const on = <T extends { readonly page: number }>(hit: T): boolean => pages.includes(hit.page);
  const page = result.page && on(result.page) ? result.page : null;
  const statblocks = result.statblocks.filter(on);
  const contents = result.contents.filter(on);
  const headings = result.headings.filter(on);
  const textPages = result.textPages.filter(on);
  return {
    ...result,
    page,
    statblocks,
    contents,
    headings,
    textPages,
    textCount: textPages.reduce((sum, group) => sum + group.count, 0),
    flat: flattenSearchHits(page, statblocks, contents, headings, textPages),
  };
}

/** Of `hits`, those on `pages`; all of them where the search is not held. */
export function onPages<T extends { readonly page: number }>(hits: readonly T[], pages: PageScope): readonly T[] {
  return pages === null ? hits : hits.filter((hit) => pages.includes(hit.page));
}
