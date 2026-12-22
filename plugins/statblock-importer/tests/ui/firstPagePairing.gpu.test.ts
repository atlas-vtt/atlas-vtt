import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The reading popover's switch for whether the first page stands alone in two pages: on where never chosen; switched
 * off, the first page stands beside the second at once, without a page turn, and the book keeps it.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** The page in each slot of the spread, left to right; `null` for an empty slot. */
const slots = (host: HTMLElement): (number | null)[] => (['left', 'right'] as const).map((side) => {
  const shown = host.querySelector<HTMLElement>(`.asi-book-slot[data-side="${side}"] [data-reader-page]`);
  return shown ? Number(shown.dataset.readerPage) : null;
});

describe('the first page alone or beside the second', () => {
  it('is alone where never chosen, and switched off stands beside the second at once, kept by the book', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 0, layout: 'spread' });
    await settle();
    expect(slots(book.host)).toEqual([null, 0]);

    const trigger = book.host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${t('reader.display.label')}"]`);
    if (!trigger) throw new Error('no display button');
    act(() => trigger.click());
    await settle(200);
    const row = [...book.host.querySelectorAll<HTMLElement>('.asi-page-display__switch')].find((each) => each.textContent === t('reader.display.firstPageAlone'));
    const toggle = row?.querySelector<HTMLElement>('[role="switch"]');
    if (!toggle) throw new Error('no switch for the first page');
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    act(() => toggle.click());
    expect(document.querySelector('.asi-page-turn__strip')).toBeNull();
    await settle();
    expect([toggle.getAttribute('aria-checked'), slots(book.host), book.job.reader.store.getState().firstPagePaired]).toEqual(['false', [0, 1], true]);

    act(() => toggle.click());
    await settle();
    expect([toggle.getAttribute('aria-checked'), slots(book.host), 'firstPagePaired' in book.job.reader.store.getState()]).toEqual(['true', [null, 0], false]);
  });
});
