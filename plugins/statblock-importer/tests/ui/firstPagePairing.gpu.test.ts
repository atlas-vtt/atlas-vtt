import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The reading popover's choice of how the pages pair up in two pages: the first alone where never chosen; paired, it
 * stands beside the second at once, without a page turn, and the book keeps it.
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
  it('is alone where never chosen, and paired stands beside the second at once, kept by the book', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 0, layout: 'spread' });
    const { host, job } = book;
    await settle();
    expect(slots(host)).toEqual([null, 0]);

    const trigger = host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${t('reader.display.label')}"]`);
    if (!trigger) throw new Error('no display button');
    act(() => trigger.click());
    await settle(200);
    const option = (label: string): HTMLElement => {
      const found = host.querySelector<HTMLElement>(`.asi-page-display [role="radio"][aria-label="${label}"]`);
      if (!found) throw new Error(`no option ${label}`);
      return found;
    };
    const [alone, together] = [option(t('reader.display.pairing.alone')), option(t('reader.display.pairing.together'))];
    const chosen = (): (string | null)[] => [alone, together].map((each) => each.getAttribute('aria-checked'));
    expect([alone.textContent, together.textContent, chosen()]).toEqual(['1 | 2–3', '1–2 | 3–4', ['true', 'false']]);

    act(() => together.click());
    expect(document.querySelector('.asi-page-turn__strip')).toBeNull();
    await settle();
    await page.screenshot({ path: '__screenshots__/pairing-choice.png' });
    expect([chosen(), slots(host), job.reader.store.getState().firstPagePaired]).toEqual([['false', 'true'], [0, 1], true]);

    act(() => alone.click());
    await settle();
    expect([chosen(), slots(host), 'firstPagePaired' in job.reader.store.getState()]).toEqual([['true', 'false'], [null, 0], false]);
  });
});
