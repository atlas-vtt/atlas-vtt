import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { ScreenStage } from '../support/screenStage';
import { WORDS } from '../support/searchBook';
import { openScreenBook, openSearchBook, readySearchPdf, settle, unacted, type SearchPdf } from '../support/searchStage';
import type { ToolBook } from '../support/toolBook';

/**
 * F in a real browser, over the invented rule book read by the plugin's own PDF worker: the search opens held to the
 * spread in view, its field names those pages where they are seen, and what it lists stands on them alone; a press of
 * the name, or Ctrl+F, searches the whole book as before. In a box of Atlas's DM screen F and B are the book's as they
 * are in its panel, while W and D, which have no panel there, go on.
 */

let book: ToolBook | null = null;
let screen: ScreenStage | null = null;
let pdf: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  pdf = await readySearchPdf({ pages: 48 });
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
  await screen?.dispose();
  screen = null;
});

/** The page numbers the list names, its pages' heads and its results' pages: in its rows drawn now, or in all of them (`through`), scrolled through. */
async function pagesNamed(host: HTMLElement, through = false): Promise<number[]> {
  const list = host.querySelector<HTMLElement>('.asi-book-find__list');
  const named = new Set<number>();
  for (let top = 0; ; top += list?.clientHeight ?? 1) {
    if (list && through) list.scrollTop = top;
    if (through) await settle(60);
    for (const each of host.querySelectorAll('.asi-book-find__group > :first-child, .asi-book-find__hit .asi-book-find__page')) named.add(Number(/\d+/.exec(each.textContent ?? '')?.[0]));
    if (!list || !through || top >= list.scrollHeight) break;
  }
  if (list) list.scrollTop = 0;
  return [...named].sort((a, b) => a - b);
}

const total = (host: HTMLElement): number => Number(/(\d+)\D*$/.exec(host.querySelector('.asi-book-find__count')?.textContent ?? '')?.[1] ?? 0);
const count = (host: HTMLElement): string | null => host.querySelector('.asi-book-find__count')?.textContent ?? null;
const currentBox = (host: HTMLElement): string => {
  const box = host.querySelector('.asi-reader-found[data-current]')?.getBoundingClientRect();
  return box ? `${Math.round(box.left)},${Math.round(box.top)}` : '';
};

describe('F: the search of the pages in view', () => {
  it('opens held to the spread in view with no results list, steps marks on Enter/Shift+Enter, scrolls only if out of view, and opens the list on widening', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 9 });
    const { host } = book;
    expect(book.press('f')).toBe(true);
    await settle(200);
    const field = host.querySelector<HTMLInputElement>('.asi-book-find input');
    const held = host.querySelector<HTMLElement>('.asi-book-find__held');
    if (!field || !held) throw new Error('The search did not open held to the pages.');
    const { left, top, right, bottom } = held.getBoundingClientRect();
    const seen = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    const inField = host.querySelector('.asi-book-find__field')?.getBoundingClientRect();
    expect([document.activeElement === field, held.textContent, held.contains(seen), inField !== undefined && left >= inField.left && right <= inField.right]).toEqual([
      true, t('book.find.onPages', { first: '10', last: '11' }), true, true,
    ]);

    await userEvent.keyboard(WORDS.common);
    await settle(900);
    const resultsWhileTyping = host.querySelector('.asi-book-find__results');
    const heldTotal = total(host);
    await page.screenshot({ path: '__screenshots__/find-page-held.png' });

    await userEvent.keyboard('{ArrowDown}{ArrowUp}');
    await settle(150);
    const afterArrows = [host.querySelector('.asi-book-find__results'), count(host)];

    await userEvent.keyboard('{Enter}');
    await settle(200);
    const first = [host.querySelector('.asi-book-find__results'), count(host), currentBox(host)];
    await userEvent.keyboard('{Enter}');
    await settle(200);
    const second = [host.querySelector('.asi-book-find__results'), count(host), currentBox(host)];
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await settle(200);
    const back = [host.querySelector('.asi-book-find__results'), count(host), currentBox(host)];

    // Zoomed in, stepping to an in-view match keeps scrollTop still; stepping to an out-of-view match scrolls to it.
    const zoomIn = host.querySelector<HTMLButtonElement>(`[aria-label="${t('book.zoomIn')}"]`);
    act(() => zoomIn?.click());
    await settle(250);
    act(() => zoomIn?.click());
    await settle(350);
    const spread = host.querySelector<HTMLElement>('.asi-book-spread');
    if (!spread) throw new Error('no spread');
    act(() => {
      spread.scrollTop = 0;
    });
    await settle(150);
    await userEvent.keyboard('{Enter}');
    await settle(250);
    const stayedInView = spread.scrollTop;
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await settle(150);
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await settle(250);
    const scrolledToHidden = spread.scrollTop;

    act(() => held.click());
    await settle(900);
    const widened = [host.querySelector('.asi-book-find__held'), host.querySelector('.asi-book-find__results') !== null, document.activeElement === field, (await pagesNamed(host)).some((each) => each < 10 || each > 11), total(host) > heldTotal];

    expect(book.press('f')).toBe(true);
    await settle(400);
    const again = [host.querySelector('.asi-book-find__results'), total(host)];
    expect(book.press('f', true)).toBe(true);
    await settle(900);
    const whole = [host.querySelector('.asi-book-find__held'), host.querySelector('.asi-book-find__results') !== null, (await pagesNamed(host)).some((each) => each < 10 || each > 11)];

    expect({
      resultsWhileTyping,
      heldTotal,
      afterArrows,
      first: [first[0], first[1], first[2] !== ''],
      second: [second[0], second[1], second[2] !== '' && second[2] !== first[2]],
      back: [back[0], back[1], back[2] === first[2]],
      stayedInView,
      scrolledToHidden: scrolledToHidden > 0,
      widened,
      again,
      whole,
    }).toEqual({
      resultsWhileTyping: null,
      heldTotal: 53,
      afterArrows: [null, t('book.find.count', { at: 1, total: 53 })],
      first: [null, t('book.find.count', { at: 1, total: 53 }), true],
      second: [null, t('book.find.count', { at: 2, total: 53 }), true],
      back: [null, t('book.find.count', { at: 1, total: 53 }), true],
      stayedInView: 0,
      scrolledToHidden: true,
      widened: [null, true, true, true, true],
      again: [null, 53],
      whole: [null, true, true],
    });
  }));
});

describe('the letters in a box of Atlas\'s DM screen', () => {
  it('takes F and B as the book\'s, and lets W and D go on', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    const opened = await openScreenBook(pdf, 900, 700, 'dark');
    screen = opened.stage;
    const { host } = opened;
    const spread = host.querySelector<HTMLElement>('.asi-book-spread');
    if (!spread) throw new Error('The book did not open in the box.');
    const press = (key: string): boolean => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      act(() => void spread.dispatchEvent(event));
      return event.defaultPrevented;
    };
    const bookmarks = (): readonly number[] => opened.stage.job()?.reader.store.getState().bookmarks ?? [];
    const used = { w: press('w'), d: press('d'), b: press('b') };
    await settle(300);
    const afterB = bookmarks().length;
    const f = press('f');
    await settle(300);
    await page.screenshot({ path: '__screenshots__/find-page-screen.png' });
    expect({ used, afterB, f, held: host.querySelector('.asi-book-find__held') !== null }).toEqual({
      used: { w: false, d: false, b: true }, afterB: 1, f: true, held: true,
    });
  }));
});
