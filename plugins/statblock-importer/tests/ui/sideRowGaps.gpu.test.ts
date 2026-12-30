import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { box } from '../support/bookOnlyPanel';
import { compiledMupdf } from '../support/mupdfWasm';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The rows of the side panel's lists stand apart: between two rows that follow one another there is the same room in
 * the contents, the bookmarks and the highlights, a third of the panel's side padding, so one row's ground never
 * touches the next one's.
 */

const OUTLINE: readonly OutlineEntry[] = [
  { title: 'The Barrows', page: 2, top: null, children: [{ title: 'Crypt of the Wight', page: 4, top: null, children: [] }] },
  { title: 'The Mire', page: 7, top: null, children: [] },
];
const GAP = 4;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** The room between each row and the next, top to bottom. */
function gaps(host: HTMLElement, rows: string): number[] {
  const boxes = [...host.querySelectorAll(rows)].map((each) => box(each)).sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0));
  return boxes.slice(1).map((each, at) => Math.round(((each[1] ?? 0) - (boxes[at]?.[3] ?? 0)) * 2) / 2);
}

describe('the rows of a side list', () => {
  it('stand the same room apart in the contents, the bookmarks and the highlights', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme: 'dark', outline: OUTLINE });
    const { job, host } = book;
    act(() => {
      for (const at of [2, 4, 6]) job.reader.edit({ type: 'toggleBookmark', page: at });
      for (const at of [0, 1, 2]) job.reader.edit({ type: 'highlight', highlight: { id: `h${at}`, page: 2, rects: [[60, 90 + at * 30, 200, 110 + at * 30]], text: `Line ${at} of the mire`, color: 'yellow', createdAt: at } });
    });
    await settle();
    const list = async (name: string): Promise<void> => {
      const tab = [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === name);
      if (!tab) throw new Error(`no ${name}`);
      await userEvent.click(tab);
      await settle();
    };
    await list('Contents');
    expect(gaps(host, '.asi-reader-side__tree-item > .asi-reader-side__row')).toEqual([GAP, GAP]);
    await list('Bookmarks');
    expect(gaps(host, '.asi-reader-side__body .asi-book-marks__row')).toEqual([GAP, GAP]);
    await list('Highlights');
    expect(gaps(host, '.asi-reader-side__highlight')).toEqual([GAP, GAP]);
  });

  it('stand that room apart in the token grid at the right too, two beside each other in its width', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme: 'dark' });
    const { job, host } = book;
    await settle();
    act(() => host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)?.click());
    await settle(200);
    const work = job.tokens;
    if (!work) throw new Error('no token work');
    act(() => {
      for (const at of [0, 1, 2]) work.book.edit({ type: 'addToken', crop: { page: 3, rect: [60, 60 + at * 150, 200, 200 + at * 150] }, name: `Wight ${at}` });
    });
    // The cells glide to their places.
    await settle(600);
    const [first, second, third] = [...host.querySelectorAll('.asi-token-cell')].map((each) => each.getBoundingClientRect());
    if (!first || !second || !third) throw new Error('no cells');
    expect([second.top - first.top, second.left - first.right, third.left - first.left, third.top - first.bottom].map(Math.round)).toEqual([0, 0, 0, GAP]);
  });
});
