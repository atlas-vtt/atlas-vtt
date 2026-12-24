import { describe, expect, it } from 'vitest';
import type { GrayImage, OcrLine } from '../../../src/scan/scanTypes';
import type { OcrTextPage } from '../../../src/textReader/ocr/ocrText';
import { recogniseBook, type BookToRecognise } from '../../../src/textReader/ocr/recogniseBook';

const white: GrayImage = { width: 4, height: 4, data: new Uint8Array(16).fill(255) };

function book(pageCount: number, done: readonly number[], signal: AbortSignal = new AbortController().signal): BookToRecognise & { drawn: number[]; heard: OcrTextPage[]; keptAt: number[] } {
  const drawn: number[] = [];
  const heard: OcrTextPage[] = [];
  const keptAt: number[] = [];
  return {
    pageCount,
    pageWidth: () => 2500,
    draw: (page) => {
      drawn.push(page);
      return Promise.resolve(white);
    },
    recogniser: { recognisePage: (_image: GrayImage): Promise<OcrLine[]> => Promise.resolve([{ text: 'Word', x0: 0, y0: 0, x1: 2, y1: 2, baseline: 2, words: [{ text: 'Word', confidence: 90, x0: 0, y0: 0, x1: 2, y1: 2 }] }]) },
    pagesInFlight: 3,
    done: new Set(done),
    signal,
    onPage: (page) => heard.push(page),
    keep: () => {
      keptAt.push(heard.length);
      return Promise.resolve();
    },
    drawn,
    heard,
    keptAt,
  };
}

describe('a book recognised once', () => {
  it('recognises every page not recognised before, tells each, and keeps them at the end', async () => {
    const run = book(4, [1]);
    await recogniseBook(run);
    expect(run.drawn.sort()).toEqual([0, 2, 3]);
    expect(run.heard.map((page) => page.page).sort()).toEqual([0, 2, 3]);
    expect(run.heard[0]?.lines[0]?.words[0]?.text).toBe('Word');
    expect(run.keptAt).toEqual([3]);
  });

  it('keeps now and then while it recognises a long book', async () => {
    const run = book(45, []);
    await recogniseBook(run);
    expect(run.keptAt).toEqual([20, 40, 45]);
  });

  it('keeps what it recognised when it is stopped', async () => {
    const stop = new AbortController();
    const run = book(10, [], stop.signal);
    const heard = run.onPage;
    run.onPage = (page) => {
      heard(page);
      if (run.heard.length === 2) stop.abort();
    };
    await expect(recogniseBook(run)).rejects.toThrow();
    const kept = run.keptAt.at(-1) ?? 0;
    expect(kept).toBeGreaterThanOrEqual(2);
    expect(kept).toBeLessThan(10);
  });
});
