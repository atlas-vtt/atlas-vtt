import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { SCROLL_AREA } from '../../src/ui/kit/scrollArea';
import { compiledMupdf } from '../support/mupdfWasm';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * A list marked as one of Atlas's scroll areas shows no scrollbar of its own, since Atlas draws its own over it: the
 * side panel's list, longer than the panel, takes no width for one.
 */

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

describe('a scroll area of Atlas\'s in the book', () => {
  it('shows no scrollbar of its own in the side panel, however long its list', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme: 'dark' });
    const { job, host } = book;
    act(() => {
      for (let at = 0; at < 60; at++) job.reader.edit({ type: 'highlight', highlight: { id: `h${at}`, page: at % 12, rects: [[60, 90 + at, 200, 100 + at]], text: `Line ${at} of the mire`, color: 'yellow', createdAt: at } });
    });
    const tab = [...host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === 'Highlights');
    if (!tab) throw new Error('no Highlights tab');
    await userEvent.click(tab);
    await settle();
    const body = host.querySelector<HTMLElement>(`.asi-reader-side__body.${SCROLL_AREA}`);
    if (!body) throw new Error('the side list is not marked');
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    expect(getComputedStyle(body).scrollbarWidth).toBe('none');
    expect(body.offsetWidth - body.clientWidth).toBe(0);
  });
});
