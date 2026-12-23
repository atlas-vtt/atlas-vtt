import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { contrast, screenNow, seenIn, type Box } from '../support/contrast';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { Rgb } from '../support/screenPixels';
import type { Theme, ToolBook } from '../support/toolBook';

/**
 * The contents list's current entry in the real panel in Chromium: its look beside a plain row and the row under the
 * pointer, how it follows the pages by the ways they are turned, and how the list brings it into view: gently, the
 * list alone, and never out of the reader's hands. The book has twenty chapters, sixteen pages each.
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

function one(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`nothing at ${selector}`);
  return element;
}

const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

const rowsOf = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.asi-reader-side__tree .asi-reader-side__row')];
const titleOf = (row: Element | null | undefined): string | null => row?.querySelector('.asi-reader-side__text')?.textContent ?? null;
/** The titles of the entries marked as the one the reader is at: one, or none. */
const current = (host: HTMLElement): (string | null)[] => [...host.querySelectorAll('.asi-reader-side__row[aria-current="true"]')].map(titleOf);
const rowNamed = (host: HTMLElement, title: string): HTMLElement | undefined => rowsOf(host).find((row) => titleOf(row) === title);

/** A turn of the wheel over the pages: one view on (`1`) or back, with no pointer moved and no focus taken. */
async function wheel(host: HTMLElement, step: 1 | -1): Promise<void> {
  one(host, '.asi-reader-page').dispatchEvent(new WheelEvent('wheel', { deltaY: step * 120, bubbles: true, cancelable: true }));
  await settle(900);
}

/** The page typed into the bar's page field, as a reader goes to a page by its number. */
async function toPage(host: HTMLElement, number: number): Promise<void> {
  await userEvent.click(one(host, 'button.asi-book-bar__where'));
  await userEvent.keyboard(`${number}{Enter}`);
  await settle(900);
}

const inView = (row: Element, list: Element): boolean => row.getBoundingClientRect().top >= list.getBoundingClientRect().top - 1 && row.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1;

describe.each(['dark', 'light'] as const satisfies readonly Theme[])('the contents list\'s current entry as it is seen, %s', (theme) => {
  it('lies on a neutral ground over the row\'s whole width, apart from a plain row and from the row under the pointer, with nothing at its side', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, theme, page: 36 });
    const { host } = book;
    expect(current(host)).toEqual(['Hollow Kings']);
    const [plain, , at, , pointed] = rowsOf(host);
    if (!plain || !at || !pointed) throw new Error('rows are missing');
    expect(at.getAttribute('aria-current')).toBe('true');
    await userEvent.hover(pointed);
    await settle(250);
    const screen = await screenNow();
    await page.screenshot({ path: `__screenshots__/contents-current-${theme}.png` });
    const ground = (row: HTMLElement): Rgb => {
      const box = boxOf(row);
      return seenIn(screen, { left: box.left + 3, right: box.left + 9, top: box.top + 8, bottom: box.bottom - 8 }).ground;
    };
    const [rest, hovered, chosen] = [ground(plain), ground(pointed), ground(at)];
    expect(contrast(chosen, rest)).toBeGreaterThanOrEqual(1.25);
    expect(contrast(hovered, rest)).toBeGreaterThanOrEqual(1.1);
    expect(contrast(chosen, hovered)).toBeGreaterThanOrEqual(1.1);
    expect(Math.max(...chosen) - Math.min(...chosen)).toBeLessThanOrEqual(4);
    // As wide as the list, and no stroke at either side: each end of the row is its ground and no more.
    const [row, list] = [boxOf(at), one(host, '.asi-reader-side__tree').getBoundingClientRect()];
    expect([Math.round(row.left - list.left), Math.round(list.right - row.right)]).toEqual([0, 0]);
    for (const strip of [{ left: row.left + 1, right: row.left + 7 }, { left: row.right - 7, right: row.right - 1 }]) expect(seenIn(screen, { ...strip, top: row.top + 9, bottom: row.bottom - 9 }).ratio).toBeLessThan(1.05);
    const style = getComputedStyle(at);
    expect([style.outlineStyle, style.boxShadow, style.borderLeftWidth, getComputedStyle(at, '::before').content]).toEqual(['none', 'none', '0px', 'none']);
    // Under the pointer it keeps its own ground.
    await userEvent.hover(at);
    await settle(250);
    const under = seenIn(await screenNow(), { left: row.left + 3, right: row.left + 9, top: row.top + 8, bottom: row.bottom - 8 }).ground;
    expect(contrast(under, chosen)).toBeLessThan(1.02);
  }));
});

describe('the contents list\'s current entry as the pages turn', () => {
  it('follows the pages by the wheel, the page field, the search and a press on an entry', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 30 });
    const { host } = book;
    const seen: (string | null)[][] = [current(host)];
    // Pages 31 and 32 lie in the second chapter; the third begins on the right page of the next two.
    await wheel(host, 1);
    seen.push(current(host));
    await wheel(host, -1);
    seen.push(current(host));
    await toPage(host, 200);
    seen.push(current(host));
    await typeSearch(host, 'thornwake');
    await userEvent.keyboard('{Enter}');
    await settle(900);
    seen.push(current(host));
    await userEvent.keyboard('{Escape}');
    const pressed = rowNamed(host, 'Lantern Law');
    if (!pressed) throw new Error('no entry');
    await userEvent.click(pressed);
    await settle(900);
    seen.push(current(host));
    expect(seen).toEqual([['Thornwake'], ['Hollow Kings'], ['Thornwake'], ['Gallowmere'], ['Thornwake'], ['Lantern Law']]);
  }));

  it('brings the current entry into view gently by scrolling the list alone, and never while the list is pointed at, scrolled or searched', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    // A panel low enough that the twenty entries do not all fit its list.
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 520, page: 3 });
    const { host, frame } = book;
    const list = one(host, '.asi-reader-side__body');
    const places = (): number[] => [window.scrollX, window.scrollY, ...[frame, one(host, '.asi-reader-side'), one(host, '.asi-book-spread')].flatMap((each) => [each.getBoundingClientRect().left, each.getBoundingClientRect().top, each.scrollTop])];
    const before = places();
    expect([list.scrollTop, list.scrollHeight > list.clientHeight + 100]).toEqual([0, true]);

    // To the last chapter, whose entry lies under the list's lower edge: it comes into view, not at once.
    await userEvent.click(one(host, 'button.asi-book-bar__where'));
    await userEvent.keyboard('310{Enter}');
    await settle(120);
    const early = list.scrollTop;
    await settle(1100);
    const last = rowNamed(host, 'Old Thornwake Road');
    expect([current(host), last !== undefined && inView(last, list)]).toEqual([['Old Thornwake Road'], true]);
    expect(early).toBeLessThan(list.scrollTop);
    expect(places()).toEqual(before);

    // The pointer over the list: the pages turn back to the book's start, and the list stays where it is.
    await toPage(host, 1);
    const down = list.scrollHeight - list.clientHeight;
    list.scrollTop = down;
    await userEvent.hover(rowsOf(host).at(-3) ?? list);
    await settle(300);
    await wheel(host, 1);
    // The current entry, the book's first, lies over the list's upper edge, and the list has not gone to it.
    const start = rowNamed(host, 'The Salt Marches');
    expect([start === undefined || !inView(start, list), list.scrollTop]).toEqual([true, down]);

    // The pointer away and the list's search field in use: it stays too.
    await userEvent.hover(one(host, '.asi-reader-page'));
    one(host, '.asi-reader-side__search-field').focus();
    await wheel(host, 1);
    expect(list.scrollTop).toBe(down);

    // Scrolled by the wheel a moment ago: it stays; left alone, the next turn brings the entry into view.
    one(host, '.asi-book-spread').focus();
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true }));
    await settle(200);
    one(host, '.asi-reader-page').dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    await settle(500);
    expect(list.scrollTop).toBe(down);
    await settle(700);
    await wheel(host, -1);
    await settle(400);
    const first = rowNamed(host, 'The Salt Marches');
    expect([current(host), first !== undefined && inView(first, list)]).toEqual([['The Salt Marches'], true]);
    expect(places()).toEqual(before);
  }));

  it('still marks the current entry among what a search of the list shows', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, page: 100 });
    const { host } = book;
    expect(current(host)).toEqual(['Lantern Law']);
    await userEvent.click(one(host, '.asi-reader-side__search-field'));
    await userEvent.keyboard('la');
    await settle(300);
    expect([rowsOf(host).length < 20, current(host)]).toEqual([true, ['Lantern Law']]);
    await userEvent.keyboard('{Control>}a{/Control}mire');
    await settle(300);
    expect(current(host)).toEqual([]);
  }));
});
