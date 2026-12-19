import { describe, expect, it } from 'vitest';
import type { TextHit } from '../../src/read/bookSearch';
import { MAX_PAGE_HITS, MAX_TEXT_HITS, PageTexts, searchPageTexts, type TextSearch } from '../../src/read/pageTexts';
import type { LayerLine } from '../../src/scan/scanTypes';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';

/** A PDF worker that answers `scan-layer` with each page's lines of text, and counts what it was asked. */
function fakeWorker(pages: readonly string[]): { readonly client: Pick<PdfWorkerClient, 'call'>; readonly asked: number[] } {
  const asked: number[] = [];
  const call = async (request: WorkerRequest): Promise<LayerLine[]> => {
    if (request.method !== 'scan-layer') throw new Error(`not asked of a search: ${request.method}`);
    asked.push(request.page);
    return (pages[request.page] ?? '').split('\n').filter(Boolean).map((text) => ({ text, words: [], x0: 0, y0: 0, x1: 100, y1: 10 }));
  };
  return { client: { call } as unknown as Pick<PdfWorkerClient, 'call'>, asked };
}

function textsOf(client: Pick<PdfWorkerClient, 'call'>): PageTexts {
  return new PageTexts((page) => client.call({ method: 'scan-layer', page }));
}

function search(query: string, pageCount: number, more: Partial<TextSearch> = {}): TextSearch & { readonly found: TextHit[] } {
  const found: TextHit[] = [];
  return { query, pageCount, signal: new AbortController().signal, onHits: (hits) => found.push(...hits), found, ...more };
}

const BOOK = Array.from({ length: 30 }, (_, page) => (page % 10 === 4 ? `Page ${page}\nA swarm of bats in the cave.` : `Page ${page}\nNothing here.`));

describe('searching the pages\' text', () => {
  it('reads every page once, finds the matches in page order, and reads nothing again for the next query', async () => {
    const worker = fakeWorker(BOOK);
    const texts = textsOf(worker.client);
    const first = search('bats', BOOK.length);
    expect(await searchPageTexts(texts, first)).toBe('done');
    expect(first.found.map((hit) => hit.page)).toEqual([4, 14, 24]);
    expect([...worker.asked].sort((a, b) => a - b)).toEqual(BOOK.map((_, page) => page));
    const second = search('nothing', BOOK.length);
    expect(await searchPageTexts(texts, second)).toBe('done');
    expect(second.found).toHaveLength(27);
    expect(worker.asked).toHaveLength(BOOK.length);
  });

  it('stops at the page it is on when the query changes', async () => {
    const worker = fakeWorker(BOOK);
    const controller = new AbortController();
    const stopped = search('bats', BOOK.length, { signal: controller.signal });
    const end = searchPageTexts(textsOf(worker.client), { ...stopped, onHits: (hits) => {
      stopped.onHits(hits);
      controller.abort();
    } });
    expect(await end).toBe('stopped');
    expect(stopped.found.map((hit) => hit.page)).toEqual([4]);
    // The first page told the book has text; no page after the one with the hit was read.
    expect(worker.asked).toEqual([0, 1, 2, 3, 4]);
  });

  it('lists at most a few matches of one page and stops at the cap', async () => {
    const pages = Array.from({ length: 40 }, () => 'bat bat bat bat bat');
    const capped = search('bat', pages.length);
    expect(await searchPageTexts(textsOf(fakeWorker(pages).client), capped)).toBe('capped');
    expect(capped.found).toHaveLength(MAX_TEXT_HITS);
    expect(capped.found.filter((hit) => hit.page === 0)).toHaveLength(MAX_PAGE_HITS);
    expect(Math.max(...capped.found.map((hit) => hit.page))).toBe(Math.ceil(MAX_TEXT_HITS / MAX_PAGE_HITS) - 1);
  });

  it('says a book without a text layer is scanned, after reading only pages spread over it', async () => {
    const pages = Array.from({ length: 200 }, () => '');
    const worker = fakeWorker(pages);
    const scanned = search('bats', pages.length);
    expect(await searchPageTexts(textsOf(worker.client), scanned)).toBe('scanned');
    expect(scanned.found).toEqual([]);
    expect(worker.asked.length).toBeLessThan(25);
    expect(worker.asked).toContain(0);
    expect(worker.asked).toContain(199);
  });

  it('searches nothing for a query of one letter', async () => {
    const worker = fakeWorker(BOOK);
    expect(await searchPageTexts(textsOf(worker.client), search(' a ', BOOK.length))).toBe('done');
    expect(worker.asked).toEqual([]);
  });

  it('asks again for a page the worker could not read', async () => {
    let fails = true;
    const texts = new PageTexts(async () => {
      if (fails) throw new Error('hung');
      return [{ text: 'A swarm of bats.', words: [], x0: 0, y0: 0, x1: 1, y1: 1 }];
    });
    expect((await texts.text(0)).text).toBe('');
    fails = false;
    expect((await texts.text(0)).text).toBe('A swarm of bats.');
  });
});
