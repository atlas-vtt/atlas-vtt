import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * A book's panel has two rows above its pages, never three, at every width and in every mode, the token tool on or off,
 * after an import, with the side panel or the token panel open: the top row holds the tools at its start, the book's
 * name and the window buttons at its end; the reader's bar the reading controls. Every button of both rows takes its
 * press where it is drawn, the tools stand leftmost, as far from the panel's left edge floating as full, and the book's
 * name on the panel's middle wherever it is not cut.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** The rows above the pages, by their boxes: how many lines of controls each holds, and where the pages begin below them. */
function rows(opened: ToolBook): { header: number; bar: number; gap: number; tall: boolean; unreached: string[] } {
  const header = opened.host.querySelector('.asi-book-header');
  const bar = opened.host.querySelector('.asi-reader-bar');
  const spread = opened.host.querySelector('.asi-reader__spread');
  if (!header || !bar || !spread) throw new Error('no rows');
  const lines = (row: Element): number => {
    const middles = new Set([...row.querySelectorAll('button')].filter((each) => each.getBoundingClientRect().width > 0).map((each) => {
      const rect = each.getBoundingClientRect();
      return Math.round((rect.top + rect.height / 2) / 12);
    }));
    return middles.size;
  };
  const buttons = [...header.querySelectorAll('button'), ...bar.querySelectorAll('button')].filter((each) => each.getBoundingClientRect().width > 0 && !each.disabled && !each.closest('[data-hidden]'));
  // A button cut by its row's end or the panel's, one whose end is square where no button joins it there, or one not
  // taking a press where it is drawn.
  const frame = opened.host.closest('.asi-panel') ?? opened.host;
  const inside = (each: HTMLElement): boolean => {
    const row = each.closest('.asi-book-header, .asi-reader-bar');
    const end = box(each)[2];
    const joined = buttons.some((other) => other !== each && Math.abs(box(other)[0] - end) <= 1.5 && Math.abs(box(other)[1] - box(each)[1]) <= 1.5);
    const style = getComputedStyle(each);
    // Only a button with a face drawn shows its end: a plain label's has no edge to cut.
    const face = !/rgba\(0, 0, 0, 0\)|transparent/.test(style.backgroundColor) || parseFloat(style.borderRightWidth) > 0;
    const rounded = joined || !face || [style.borderTopRightRadius, style.borderBottomRightRadius].every((corner) => parseFloat(corner) > 0);
    return rounded && end <= box(frame)[2] && (!row || end <= box(row)[2] - parseFloat(getComputedStyle(row).paddingRight) + 0.5);
  };
  const unreached = buttons.filter((each) => {
    const [left, top, right, bottom] = box(each);
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return !hit || !(hit === each || each.contains(hit)) || !inside(each);
  }).map((each) => each.getAttribute('aria-label') ?? each.textContent ?? '');
  // A row of controls is a control's height and its padding: no row stands taller than one line of them.
  const oneLine = (row: Element): boolean => box(row)[3] - box(row)[1] <= 60;
  return { header: lines(header), bar: lines(bar), gap: Math.round(box(spread)[1] - box(bar)[3]), tall: !oneLine(header) || !oneLine(bar), unreached };
}

/** How far the book's name stands from the panel's middle, in pixels; 0 where it is cut, which then gives way. */
function nameOffMiddle(opened: ToolBook): number {
  const name = opened.host.querySelector<HTMLElement>('.asi-book-header .asi-scan__file');
  const frame = opened.host.closest<HTMLElement>('.asi-panel') ?? opened.host;
  if (!name) throw new Error('no name');
  if (name.scrollWidth > name.clientWidth) return 0;
  return Math.abs((box(name)[0] + box(name)[2]) / 2 - (box(frame)[0] + box(frame)[2]) / 2);
}

const PLACES: readonly (readonly [string, ToolBookPlace])[] = [
  ['480', { mode: 'floating', width: 480, height: 640, layout: 'single' }],
  ['534', { mode: 'floating', width: 534, height: 640, layout: 'single' }],
  ['600', { mode: 'floating', width: 600, height: 640, layout: 'single' }],
  ['640', { mode: 'floating', width: 640, height: 640 }],
  ['704', { mode: 'floating', width: 704, height: 700 }],
  ['800', { mode: 'floating', width: 800, height: 700 }],
  ['1100', { mode: 'floating', width: 1100, height: 700 }],
  ['full', { mode: 'full' }],
];

describe('the rows above a book\'s pages', () => {
  for (const [name, place] of PLACES) {
    it(`are two, each one line, reading, with the token tool on, after an import and with its panel and the side panel open, every button taking its press, ${name}`, async () => {
      book = await openToolBook({ ...place, page: 3 });
      await settle();
      const opened = book;
      const press = (selector: string): void => act(() => opened.host.querySelector<HTMLButtonElement>(selector)?.click());
      const seen: ReturnType<typeof rows>[] = [rows(opened)];
      press(`.asi-book-header [aria-label="${t('reader.tool.tokens')}"]`);
      await settle();
      seen.push(rows(opened));
      const work = opened.job.tokens;
      if (!work) throw new Error('no token work');
      act(() => work.book.edit({ type: 'addToken', crop: { page: 3, rect: [60, 60, 200, 200] }, name: 'Barrow Wight' }));
      await act(async () => work.book.save());
      await settle();
      seen.push(rows(opened));
      press('.asi-token-sheet-button');
      press(`[aria-label="${t('reader.side.show')}"]`);
      await settle();
      seen.push(rows(opened));
      const two = { header: 1, bar: 1, gap: 0, tall: false, unreached: [] };
      expect(seen).toEqual([two, two, two, two]);
      expect(nameOffMiddle(opened)).toBeLessThanOrEqual(1);
    });
  }

  it('hold the tools leftmost, as far from the panel\'s left edge floating as full', async () => {
    const fromLeft = async (place: ToolBookPlace): Promise<number> => {
      book = await openToolBook({ ...place, page: 3 });
      await settle();
      const header = book.host.querySelector('.asi-book-header');
      const tools = book.host.querySelector('.asi-reader-tools');
      const frame = book.host.closest('.asi-panel') ?? book.host;
      if (!header || !tools) throw new Error('no tools');
      const leftmost = [...header.querySelectorAll('button, .asi-scan__file')].every((each) => box(each)[0] >= box(tools)[0] - 0.5);
      const distance = leftmost ? Math.round(box(tools)[0] - box(frame)[0]) : -1;
      await book.unmount();
      book = null;
      return distance;
    };
    const [floating, full] = [await fromLeft({ mode: 'floating', width: 1100, height: 700 }), await fromLeft({ mode: 'full' })];
    expect([floating > 0, full > 0]).toEqual([true, true]);
    // Within the floating frame's border, which a full panel has none of.
    expect(Math.abs(floating - full)).toBeLessThanOrEqual(1.5);
  });
});
