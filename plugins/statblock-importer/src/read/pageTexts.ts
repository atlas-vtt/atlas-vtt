import type { LayerLine } from '../scan/scanTypes';
import { samplePages } from '../source/docInfo';
import { foldQuery, foldText, textHits, type FoldedText, type TextHit } from './bookSearch';

/**
 * The text of a book's pages for search, as the PDF's text layer holds it (visible text, or the
 * hidden text a recogniser laid over a scan): read from the PDF worker once per page and session,
 * never recognised again. A search walks the pages in order in the background and can be stopped.
 */

/** A page's text layer, as the worker's `scan-layer` hands it. */
export type PageLayer = (page: number) => Promise<readonly LayerLine[]>;

/** Hits a search lists at most, and on one page at most. */
export const MAX_TEXT_HITS = 50;
export const MAX_PAGE_HITS = 3;
/** The shortest query the pages' text is searched for. */
export const MIN_TEXT_QUERY = 2;

const LETTER = /\p{L}/u;

export class PageTexts {
  private readonly texts = new Map<number, Promise<FoldedText>>();

  constructor(private readonly layer: PageLayer) {}

  /** The page's text; a page the worker could not read counts as empty, and is asked for again next time. */
  text(page: number): Promise<FoldedText> {
    const known = this.texts.get(page);
    if (known) return known;
    const read = this.layer(page).then(
      (lines) => foldText(lines.map((line) => line.text).join(' ')),
      () => {
        this.texts.delete(page);
        return foldText('');
      },
    );
    this.texts.set(page, read);
    return read;
  }
}

/** How a search of the pages' text ended. `scanned`: the PDF has no text layer to search. */
export type TextSearchEnd = 'done' | 'capped' | 'scanned' | 'stopped';

export interface TextSearch {
  readonly query: string;
  readonly pageCount: number;
  readonly signal: AbortSignal;
  /** The hits of one page, in page order. */
  readonly onHits: (hits: readonly TextHit[]) => void;
}

/**
 * Searches the pages' text for `query`, page by page from the first. Pages spread over the book are
 * read first: where none of them holds a letter, the PDF has no text layer and nothing more is read.
 */
export async function searchPageTexts(texts: PageTexts, search: TextSearch): Promise<TextSearchEnd> {
  const query = foldQuery(search.query);
  if (query.length < MIN_TEXT_QUERY) return 'done';
  let found = false;
  for (const page of samplePages(search.pageCount)) {
    if (search.signal.aborted) return 'stopped';
    if (LETTER.test((await texts.text(page)).folded)) {
      found = true;
      break;
    }
  }
  if (search.signal.aborted) return 'stopped';
  if (!found) return 'scanned';
  let count = 0;
  for (let page = 0; page < search.pageCount; page++) {
    if (search.signal.aborted) return 'stopped';
    const text = await texts.text(page);
    if (search.signal.aborted) return 'stopped';
    const hits = textHits(text, query, page, Math.min(MAX_PAGE_HITS, MAX_TEXT_HITS - count));
    count += hits.length;
    if (hits.length > 0) search.onHits(hits);
    if (count >= MAX_TEXT_HITS) return page + 1 < search.pageCount ? 'capped' : 'done';
  }
  return 'done';
}
