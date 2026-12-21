import type { StoredHeadingTuple } from '../read/headingDetect';
import { readWhole, removeWhole, writeWhole, type Disk } from './bookFiles';
import { isNumber, isString } from './fileParse';

/**
 * Persisted book search index, `search/<sha256>.json`: compact per-page text, line boxes, and
 * detected headings so reopening a book makes search instant without re-reading every PDF page.
 * Strictly derived cache (no user data): an unreadable, older-version, or mismatched-pageCount
 * file is ignored and rebuilt from the PDF, and forgetting a book removes its file.
 */

export const SEARCH_INDEX_VERSION = 1;

export interface StoredIndexPage {
  /** Cleaned lines joined by `'\n'`. */
  readonly t: string;
  /** Flat rounded `[x0, y0, x1, y1, ...]` in page points, 4 numbers per line. */
  readonly r: readonly number[];
  /** Detected headings on this page: `[line, span, size, title]`. */
  readonly h: readonly StoredHeadingTuple[];
}

export interface StoredSearchIndex {
  readonly version: typeof SEARCH_INDEX_VERSION;
  readonly pageCount: number;
  readonly scanned: boolean;
  /** Length equals `pageCount` when `scanned` is `false`; empty when `scanned` is `true`. */
  readonly pages: readonly StoredIndexPage[];
}

function parseHeadingTuple(value: unknown, lineCount: number): StoredHeadingTuple | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const [line, span, size, title] = value as unknown[];
  if (!isNumber(line) || !Number.isInteger(line) || line < 0 || line >= lineCount) return null;
  if (!isNumber(span) || !Number.isInteger(span) || span < 1 || line + span > lineCount) return null;
  if (!isNumber(size) || size <= 0 || !isString(title) || title.length === 0) return null;
  return [line, span, size, title];
}

function parsePage(value: unknown): StoredIndexPage | null {
  if (!value || typeof value !== 'object') return null;
  const { t, r, h } = value as Record<string, unknown>;
  if (!isString(t) || !Array.isArray(r) || !Array.isArray(h)) return null;
  const lineCount = t === '' ? 0 : t.split('\n').length;
  if (r.length !== lineCount * 4) return null;
  const rects: number[] = [];
  for (const num of r) {
    if (!isNumber(num)) return null;
    rects.push(num);
  }
  const headings: StoredHeadingTuple[] = [];
  for (const item of h) {
    const parsed = parseHeadingTuple(item, lineCount);
    if (!parsed) return null;
    headings.push(parsed);
  }
  return { t, r: rects, h: headings };
}

/**
 * Validates and parses a stored search index file. Returns `null` on invalid JSON, wrong version,
 * mismatched `expectedPageCount`, or any malformed page record so the caller rebuilds cleanly.
 */
export function parseSearchIndex(text: string, expectedPageCount: number): StoredSearchIndex | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { version, pageCount, scanned, pages } = value as Record<string, unknown>;
  if (version !== SEARCH_INDEX_VERSION) return null;
  if (!isNumber(pageCount) || !Number.isInteger(pageCount) || pageCount !== expectedPageCount || pageCount < 0) return null;
  if (typeof scanned !== 'boolean' || !Array.isArray(pages)) return null;
  if (scanned) return { version: SEARCH_INDEX_VERSION, pageCount, scanned: true, pages: [] };
  if (pages.length !== pageCount) return null;
  const parsed: StoredIndexPage[] = [];
  for (const entry of pages) {
    const page = parsePage(entry);
    if (!page) return null;
    parsed.push(page);
  }
  return { version: SEARCH_INDEX_VERSION, pageCount, scanned: false, pages: parsed };
}

export function serializeSearchIndex(index: StoredSearchIndex): string {
  return `${JSON.stringify(index)}\n`;
}

/** Per-book search index files in `<pluginDir>/search/<sha256>.json`, queued per book hash. */
export class SearchIndexFiles {
  constructor(private readonly disk: Disk, readonly dir: string) {}

  path(sha256: string): string {
    return `${this.dir}/${sha256}.json`;
  }

  /** Reads and validates the book's index; returns `null` when absent, unreadable, or outdated. */
  read(sha256: string, expectedPageCount: number): Promise<StoredSearchIndex | null> {
    return this.disk.queue.run(sha256, () => readWhole(this.disk.adapter, this.path(sha256), (text) => parseSearchIndex(text, expectedPageCount), 'search index'));
  }

  /** Writes the completed index atomically unless `wanted` says the book was closed or forgotten. */
  write(sha256: string, index: StoredSearchIndex, wanted: () => boolean = () => true): Promise<void> {
    return this.disk.queue.run(sha256, async () => {
      if (wanted()) await writeWhole(this.disk.adapter, this.dir, this.path(sha256), serializeSearchIndex(index), this.disk.ensuredDirs);
    });
  }

  remove(sha256: string): Promise<void> {
    return this.disk.queue.run(sha256, () => this.removeNow(sha256));
  }

  removeNow(sha256: string): Promise<void> {
    return removeWhole(this.disk.adapter, this.path(sha256));
  }
}
