import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { WORDS } from '../support/searchBook';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { ToolBook } from '../support/toolBook';

/**
 * The active row of the search's list stands in its panel as Atlas's rows of a menu stand in theirs: as far from the
 * panel's inner edge at its side as below it once the list is scrolled to its end, its corners concentric with the
 * panel's, the panel's inner radius less that gap.
 */

let book: ToolBook | null = null;
let pdf: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  pdf = await readySearchPdf();
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

describe('the search list\'s active row in its panel', () => {
  it('keeps one gap to the panel at its sides and below, its corners concentric with the panel\'s', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 3 });
    const { host } = book;
    await typeSearch(host, WORDS.rare);
    const panel = host.querySelector<HTMLElement>('.asi-book-find__results');
    const list = host.querySelector<HTMLElement>('.asi-book-find__list');
    if (!panel || !list) throw new Error('no list');
    list.scrollTop = list.scrollHeight;
    await settle(250);
    const hits = [...host.querySelectorAll<HTMLElement>('.asi-book-find__hit')];
    const last = hits.reduce((low, hit) => (hit.getBoundingClientRect().bottom > low.getBoundingClientRect().bottom ? hit : low));
    await userEvent.hover(host.querySelector<HTMLElement>('.asi-book-find__field') ?? host);
    await userEvent.hover(last);
    await settle(250);
    expect(last.getAttribute('aria-selected')).toBe('true');

    const style = getComputedStyle(panel);
    const border = parseFloat(style.borderTopWidth);
    const inner = parseFloat(style.borderTopLeftRadius) - border;
    const outside = panel.getBoundingClientRect();
    const row = last.getBoundingClientRect();
    const gaps = [row.left - (outside.left + border), outside.right - border - row.right, outside.bottom - border - row.bottom];
    const [side] = gaps;
    for (const gap of gaps) expect(Math.abs(gap - side!), `gaps ${gaps.join(', ')}`).toBeLessThan(0.5);
    expect(side).toBeGreaterThan(0);
    expect(Math.abs(parseFloat(getComputedStyle(last).borderBottomLeftRadius) - (inner - side!)), `radius vs ${inner} - ${side}`).toBeLessThan(0.5);
  }));
});
