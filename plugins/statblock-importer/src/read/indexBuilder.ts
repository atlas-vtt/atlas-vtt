import { samplePages } from '../source/docInfo';
import type { IndexedPageBatch } from '../worker/protocol';
import { accumulateBodySizes, modeBodySize, type RawIndexPage } from './headingDetect';

/**
 * Sample-first worker driver for building a book's search index.
 * Probes spread pages first to detect scanned PDFs without a text layer and establish the book's
 * body font size before streaming the remaining pages in time-bounded batches.
 */

const HAS_LETTER = /\p{L}/u;
const BATCH_PAGES = 16;

export interface IndexWorkerDriver {
  readonly pageCount: number;
  readonly workerBudgetMs: number;
  readonly indexPages: (pages: readonly number[], signal: AbortSignal, budgetMs?: number) => Promise<IndexedPageBatch>;
  readonly isIndexed: (page: number) => boolean;
  readonly onPage: (page: number, raw: RawIndexPage, bookBody: number) => void;
  readonly onBatch: (force: boolean) => void;
}

function initialSampleSubset(samples: readonly number[]): number[] {
  if (samples.length <= 5) return [...samples];
  const picks = [0, Math.floor(samples.length * 0.25), Math.floor(samples.length * 0.5), Math.floor(samples.length * 0.75), samples.length - 1];
  return [...new Set(picks.map((index) => samples[index]).filter((page): page is number => page !== undefined))];
}

function hasLetter(raw: RawIndexPage): boolean {
  for (const line of raw.lines) if (HAS_LETTER.test(line.text)) return true;
  return false;
}

/**
 * Probes evenly spread sample pages; returns `'scanned'` if none has letters, `'stopped'` if
 * aborted, or `'text'` after committing the sampled pages with the estimated book body font size.
 */
export async function probeBookSamples(
  driver: IndexWorkerDriver,
  bodyHist: Map<number, number>,
  signal: AbortSignal,
): Promise<'text' | 'scanned' | 'stopped'> {
  const allSamples = samplePages(driver.pageCount);
  const first = initialSampleSubset(allSamples);
  const rest = allSamples.filter((page) => !first.includes(page));
  const sampled: { readonly page: number; readonly data: RawIndexPage }[] = [];

  const readList = async (list: readonly number[]): Promise<boolean> => {
    let offset = 0;
    let foundLetter = false;
    while (offset < list.length) {
      if (signal.aborted) return false;
      const reply = await driver.indexPages(list.slice(offset), signal, driver.workerBudgetMs);
      if (signal.aborted) return false;
      if (reply.pages.length === 0) break;
      for (const entry of reply.pages) {
        sampled.push(entry);
        accumulateBodySizes(bodyHist, entry.data.lines);
        if (hasLetter(entry.data)) foundLetter = true;
      }
      offset += reply.pages.length;
    }
    return foundLetter;
  };

  const foundFirst = await readList(first);
  if (signal.aborted) return 'stopped';
  const foundText = foundFirst || (rest.length > 0 && (await readList(rest)));
  if (signal.aborted) return 'stopped';
  if (!foundText) return 'scanned';

  const body = modeBodySize(bodyHist);
  for (const entry of sampled) driver.onPage(entry.page, entry.data, body);
  driver.onBatch(true);
  return 'text';
}

/** Streams all remaining unindexed pages in sequential time-bounded batches. Returns `true` when finished. */
export async function streamRemainingPages(
  driver: IndexWorkerDriver,
  bodyHist: Map<number, number>,
  signal: AbortSignal,
): Promise<boolean> {
  let cursor = 0;
  while (cursor < driver.pageCount) {
    if (signal.aborted) return false;
    const batch: number[] = [];
    while (cursor < driver.pageCount && batch.length < BATCH_PAGES) {
      if (!driver.isIndexed(cursor)) batch.push(cursor);
      cursor++;
    }
    if (batch.length === 0) break;
    let offset = 0;
    while (offset < batch.length) {
      if (signal.aborted) return false;
      const reply = await driver.indexPages(batch.slice(offset), signal, driver.workerBudgetMs);
      if (signal.aborted) return false;
      if (reply.pages.length === 0) break;
      const body = modeBodySize(bodyHist);
      for (const entry of reply.pages) {
        accumulateBodySizes(bodyHist, entry.data.lines);
        driver.onPage(entry.page, entry.data, body || modeBodySize(bodyHist));
      }
      offset += reply.pages.length;
      driver.onBatch(false);
    }
  }
  return !signal.aborted;
}
