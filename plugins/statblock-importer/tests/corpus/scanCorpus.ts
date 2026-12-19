import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { anchorsOf } from '../../src/scan/anchors';
import { boxesAround, usualWidths } from '../../src/scan/pixels/boxAround';
import type { LayerLine, PageEdges, ScanBox } from '../../src/scan/scanTypes';
import { layerWordCounts, type PageVocabulary } from '../../src/scan/vocabulary';
import { cachedPagesOf, layerLinesOf, pageEdgesOf, scanBoxesOf, type CachedEdges, type CachedPage } from '../scan/scanLabFormat';
import { corpusDir } from './corpusBooks';

/**
 * The scanned books of the local corpus, as its `scan-lab/cache/` folder keeps them: every statblock
 * box with its recognised lines and second looks (`<book>.ocr.json`), the pages' embedded text
 * layers (`<book>.jsonl`) and their edge runs (`<book>.edges.json`). The folder names the books and
 * `scan-lab/reached.reader.json` holds what the scan reader's outcome for each reached; nothing of a
 * book is ever committed.
 */

export const GOLDEN = path.join(corpusDir(), 'goldens', 'srd-5.2.1.golden.json');
/** A folder with the books themselves (`<book>.pdf`), where the environment names one. */
export const PDF_DIR = process.env.ATLAS_SCAN_PDFS ?? '';

export function cached(name: string): string {
  return path.join(corpusDir(), 'scan-lab', 'cache', name);
}

/** The books the cache folder holds: each `<book>.ocr.json` (other scans of a book carry a second dot). */
export const BOOKS: readonly string[] = existsSync(cached('')) ? readdirSync(cached('')).flatMap((file) => /^([^.]+)\.ocr\.json$/.exec(file)?.[1] ?? []).sort() : [];

export const hasCaches = BOOKS.length > 0 && BOOKS.every((book) => existsSync(cached(`${book}.jsonl`)));
export const hasPdfs = hasCaches && PDF_DIR !== '' && BOOKS.every((book) => existsSync(path.join(PDF_DIR, `${book}.pdf`)));

export function isBook(name: string): boolean {
  return BOOKS.includes(name);
}

/** What the reader's outcome for a book reached; against its truth too, for the one book that has one. */
export interface Reached {
  readonly read: number;
  /** Statblocks without a doubt. */
  readonly unflagged: number;
  /** The share of the statblocks' values whose place on the page was kept. */
  readonly placed: number;
  /**
   * Against the truth in the shapes notes hold. `errorsOfOurs` is held only where the corpus folder
   * has the book's known differences (`knownDifferences.ts`).
   */
  readonly truth?: { readonly matched: number; readonly fieldShare: number; readonly whollyRight: number; readonly errorsOfOurs: number };
  /** Against the book's names truth (`namesTruth`): how many statblocks read their printed name. */
  readonly names?: { readonly right: number };
}

const REACHED_FILE = path.join(corpusDir(), 'scan-lab', 'reached.reader.json');
const REACHED = existsSync(REACHED_FILE) ? JSON.parse(readFileSync(REACHED_FILE, 'utf8')) as Record<string, Reached> : {};

/** A change to the reader may raise these and must not fall below them. */
export function reached(book: string): Reached | undefined {
  return REACHED[book];
}

/** A statblock's printed name and the zero-based page of its box, as checked on a render of the page. */
export interface PrintedName {
  readonly page: number;
  readonly name: string;
}

function namesFile(book: string): string {
  return path.join(corpusDir(), 'scan-lab', `names.${book}.json`);
}

/** The books with a names truth: every statblock's printed name in reading order (`scan-lab/names.<book>.json`). */
export const NAMED: readonly string[] = BOOKS.filter((book) => existsSync(namesFile(book)));

export function namesTruth(book: string): PrintedName[] {
  return JSON.parse(readFileSync(namesFile(book), 'utf8')) as PrintedName[];
}

/** The book whose reading is scored against the truth (`GOLDEN`). */
export const SCORED = BOOKS.find((book) => reached(book)?.truth !== undefined) ?? '';

export interface CachedBook {
  readonly boxes: ScanBox[];
  readonly pages: CachedPage[];
  /** The layer lines of every page, by page index. */
  readonly layers: LayerLine[][];
  readonly vocabulary: PageVocabulary;
}

const books = new Map<string, CachedBook>();

export function cachedBook(book: string): CachedBook {
  const known = books.get(book);
  if (known) return known;
  const pages = cachedPagesOf(readFileSync(cached(`${book}.jsonl`), 'utf8'));
  const layers = pages.map(layerLinesOf);
  const loaded: CachedBook = {
    boxes: scanBoxesOf(readFileSync(cached(`${book}.ocr.json`), 'utf8')),
    pages,
    layers,
    vocabulary: new Map(layers.map((lines, page) => [page, layerWordCounts(lines.map((line) => line.text))])),
  };
  books.set(book, loaded);
  return loaded;
}

/** The cached edge runs of a book's pages; none for a page that was not rendered. */
export function bookEdges(book: string): (page: number) => PageEdges | null {
  const byPage = JSON.parse(readFileSync(cached(`${book}.edges.json`), 'utf8')) as (CachedEdges | null)[];
  return (page) => {
    const edges = byPage[page];
    return edges ? pageEdgesOf(edges) : null;
  };
}

/** The widths a book's statblock boxes usually have, from a first pass over all its pages. */
export function bookWidths(layers: readonly LayerLine[][], edgesOf: (page: number) => PageEdges | null): number[] {
  return usualWidths(layers.flatMap((lines, page) => {
    const edges = edgesOf(page);
    return edges ? boxesAround(anchorsOf(lines, edges.scale), edges).filter((box) => !box.continuation).map((box) => box.x1 - box.x0) : [];
  }));
}

/** How many second looks a book's boxes hold, how many of them read something, and how many there are of each kind. */
export function looksOf(boxes: readonly ScanBox[]): { taken: number; read: number; kinds: Record<string, number> } {
  const looks = boxes.flatMap((box) => box.parts.flatMap((part) => part.looks ?? []));
  const kinds: Record<string, number> = {};
  for (const look of looks) kinds[look.kind ?? 'number'] = (kinds[look.kind ?? 'number'] ?? 0) + 1;
  return { taken: looks.length, read: looks.filter((look) => look.text !== '').length, kinds };
}
