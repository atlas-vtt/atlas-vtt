/**
 * A book's pages by the numbers printed on them, where its own numbering is known: from the PDF's page labels, from
 * one steady offset between the file's count and the number standing alone at the head or foot of its pages
 * (`printedOffset.ts`), else by the file's own count. Pure.
 */

/** Where the numbers come from: the PDF's labels, the pages' own print, or the file's count (the numbering is not known). */
export type NumberingSource = 'labels' | 'printed' | 'file';

export interface PageNumbers {
  readonly source: NumberingSource;
  /** The page's number as the reader shows it: the printed one where the page has one, else its count in the file. */
  readonly label: (page: number) => string;
  /** Whether the page has a printed number of its own. */
  readonly printed: (page: number) => boolean;
  /** The page a typed number names: a printed number or label first, `#12` the file's twelfth page; `null` for none. */
  readonly pageOf: (text: string) => number | null;
  /** The page printed `number` stands on; `null` where no page carries it or the numbering is not known. */
  readonly printedPage: (number: number) => number | null;
}

/** `#12`: the file's own count, whatever the pages print. */
const FILE_COUNT = /^#\s*(\d{1,6})$/;
/** "p. 12", "pp. 12", "page 12": the word before a number is no part of it. */
const PAGE_WORD = /^(?:pages?|pp?\.?)\s*/i;

function inBook(page: number, pageCount: number): number | null {
  return Number.isInteger(page) && page >= 0 && page < pageCount ? page : null;
}

/** The file's page a `#12` names, or `undefined` where the text is no such count. */
function fileCount(text: string, pageCount: number): number | null | undefined {
  const count = FILE_COUNT.exec(text)?.[1];
  return count === undefined ? undefined : inBook(Number(count) - 1, pageCount);
}

/** The pages by the file's count, as a book whose numbering is not known shows them. */
export function fileNumbers(pageCount: number): PageNumbers {
  return {
    source: 'file',
    label: (page) => String(page + 1),
    printed: () => false,
    pageOf: (text) => {
      const typed = text.trim();
      const count = fileCount(typed, pageCount);
      if (count !== undefined) return count;
      const number = /^\d{1,6}$/.exec(typed.replace(PAGE_WORD, ''))?.[0];
      return number === undefined ? null : inBook(Number(number) - 1, pageCount);
    },
    printedPage: () => null,
  };
}

/** The pages printed `offset` past the file's count: the file's page `n` (from one) prints `n + offset`; pages it would number below one print none. */
export function offsetNumbers(pageCount: number, offset: number): PageNumbers {
  const printedPage = (number: number): number | null => (number >= 1 ? inBook(number - offset - 1, pageCount) : null);
  return {
    source: 'printed',
    label: (page) => String(page + 1 + offset >= 1 ? page + 1 + offset : page + 1),
    printed: (page) => page + 1 + offset >= 1,
    pageOf: (text) => {
      const typed = text.trim();
      const count = fileCount(typed, pageCount);
      if (count !== undefined) return count;
      const number = /^\d{1,6}$/.exec(typed.replace(PAGE_WORD, ''))?.[0];
      return number === undefined ? null : printedPage(Number(number));
    },
    printedPage,
  };
}

/**
 * The pages by the PDF's own labels (roman numerals and prefixes as the PDF names them); `null` where it has none,
 * and the numbers printed past the file's count where its labels are no more than a count with an offset.
 */
export function labelNumbers(labels: readonly string[]): PageNumbers | null {
  const pageCount = labels.length;
  if (pageCount === 0 || labels.every((label) => label.trim() === '')) return null;
  const counted = labels.every((label, page) => label === String(page + 1));
  if (counted) return offsetNumbers(pageCount, 0);
  const byLabel = new Map<string, number>();
  labels.forEach((label, page) => {
    const key = label.trim().toLowerCase();
    if (key && !byLabel.has(key)) byLabel.set(key, page);
  });
  return {
    source: 'labels',
    label: (page) => labels[page]?.trim() || String(page + 1),
    printed: (page) => (labels[page]?.trim() ?? '') !== '',
    pageOf: (text) => {
      const typed = text.trim();
      const count = fileCount(typed, pageCount);
      if (count !== undefined) return count;
      return byLabel.get(typed.toLowerCase()) ?? byLabel.get(typed.replace(PAGE_WORD, '').toLowerCase()) ?? null;
    },
    printedPage: (number) => byLabel.get(String(number)) ?? null,
  };
}
