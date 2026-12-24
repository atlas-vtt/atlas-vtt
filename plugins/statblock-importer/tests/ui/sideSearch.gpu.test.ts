import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import type { BookSession } from '../../src/book/BookSession';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { box } from '../support/bookOnlyPanel';
import { compiledMupdf } from '../support/mupdfWasm';
import { screenStage, type ScreenStage } from '../support/screenStage';
import { near, screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type Theme, type ToolBook, type ToolBookPlace } from '../support/toolBook';

/**
 * The search of each side list in the real reader: a field drawn on nothing, whose pixels and those around it are the
 * side panel's ground whether it rests, is pointed at, is focused or holds text; a press puts the caret in it, and what
 * is typed filters its list, in a wide panel, in a narrow panel's sheet and in a box of Atlas's DM screen. Pictures dark
 * and light.
 */

const OUTLINE: readonly OutlineEntry[] = [
  { title: 'The Barrows', page: 2, top: null, children: [{ title: 'Crypt of the Wight', page: 4, top: null, children: [{ title: 'Treasure', page: 5, top: null, children: [] }] }] },
  { title: 'The Mire', page: 7, top: null, children: [{ title: 'Hag\'s Hut', page: 8, top: null, children: [] }, { title: 'Sunken Shrine', page: 9, top: null, children: [] }] },
];

let book: ToolBook | null = null;
let stage: ScreenStage | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
  await stage?.dispose();
  stage = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** A bookmark named and one not, and a highlight, as a GM leaves them, within the six pages of the DM screen's book too. */
function marked(job: BookSession): void {
  act(() => {
    job.reader.edit({ type: 'toggleBookmark', page: 2 });
    job.reader.edit({ type: 'toggleBookmark', page: 4 });
    job.reader.edit({ type: 'nameBookmark', page: 4, name: 'Bog lights' });
    job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 2, rects: [[60, 90, 200, 110]], text: 'The wight wakes at dusk', color: 'yellow', createdAt: 1 } });
  });
}

async function opened(place: Partial<ToolBookPlace> = {}, theme: Theme = 'dark'): Promise<ToolBook> {
  book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, theme, outline: OUTLINE, ...place });
  marked(book.job);
  await settle();
  return book;
}

const field = (root: ParentNode): HTMLInputElement => {
  const found = root.querySelector<HTMLInputElement>('.asi-reader-side__search-field');
  if (!found) throw new Error('no search');
  return found;
};

async function list(root: ParentNode, name: string): Promise<void> {
  const tab = [...root.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === name);
  if (!tab) throw new Error(`no ${name}`);
  await userEvent.click(tab);
  await settle();
}

const rows = (root: ParentNode): string[] => [...root.querySelectorAll('.asi-reader-side__body :is(.asi-reader-side__text, .asi-book-marks__go, .asi-book-marks__empty)')].map((each) => each.textContent ?? '');

/**
 * Spots along the edges of the search row and of its field at rest, on them and two pixels out, but at the row's end,
 * where the way to clear the text stands while there is text: what a box, a ring, a tint or a line under it would change.
 */
function edgeSpots(root: ParentNode): [number, number][] {
  const row = root.querySelector('.asi-reader-side__search');
  if (!row) throw new Error('no search row');
  const [left, top, right, bottom] = box(row);
  const end = right - 28;
  const spots: [number, number][] = [];
  for (let x = Math.ceil(left) + 1; x < end; x += 3) for (const y of [top - 2, top + 1, bottom - 2, bottom + 1]) spots.push([x, Math.round(y)]);
  for (let y = Math.ceil(top) + 1; y < bottom - 1; y += 3) for (const x of [left - 2, left + 1]) spots.push([Math.round(x), y]);
  // The field's own edges, where a border or a ring of its own would be drawn: past the few letters at its start, which
  // its box holds closely, and two pixels out at its start.
  const [fieldLeft, fieldTop, fieldRight, fieldBottom] = box(field(root));
  for (let x = Math.ceil(fieldLeft + (fieldRight - fieldLeft) * 0.6); x < Math.min(fieldRight, end); x += 3) for (const y of [fieldTop - 2, fieldTop, fieldBottom - 1, fieldBottom + 1]) spots.push([x, Math.round(y)]);
  for (let y = Math.ceil(fieldTop); y < fieldBottom; y += 3) spots.push([Math.round(fieldLeft - 2), y]);
  return spots;
}

async function edges(spots: readonly [number, number][]): Promise<Rgb[]> {
  const pixel = await screenPixels();
  return spots.map(([x, y]) => pixel(x, y));
}

/** The side panel's own ground, as the page lays it under the search. */
function ground(root: ParentNode): Rgb {
  const side = root.querySelector('.asi-reader-side');
  const [r = 0, g = 0, b = 0] = (side ? getComputedStyle(side).backgroundColor : '').match(/\d+/g)?.map(Number) ?? [];
  return [r, g, b];
}

const away = (): Promise<void> => userEvent.hover(document.body, { position: { x: 1270, y: 790 } });

describe('the search of a side list', () => {
  for (const theme of ['dark', 'light'] as const) {
    it(`is the side panel's ground at rest, pointed at, focused and holding text, ${theme}`, async () => {
      const one = await opened({}, theme);
      const input = field(one.host);
      await away();
      await settle();
      const spots = edgeSpots(one.host);
      const rest = await edges(spots);
      await userEvent.hover(input);
      await settle();
      const hovered = await edges(spots);
      await userEvent.click(input);
      await away();
      await settle();
      const focused = await edges(spots);
      const caret = [document.activeElement === input, input.selectionStart];
      await userEvent.type(input, 'hut');
      await settle();
      const typed = await edges(spots);
      const plain = ground(one.host);
      const off = (spots: Rgb[]): number => spots.filter((spot, at) => !near(spot, rest[at] ?? [-9, -9, -9], 2)).length;
      expect([rest.filter((spot) => !near(spot, plain, 2)).length, off(hovered), off(focused), off(typed), caret, rows(one.host)]).toEqual([0, 0, 0, 0, [true, 0], ['The Mire', 'Hag\'s Hut']]);
    });
  }

  it('filters each list by its own text, and says when it finds nothing', async () => {
    const one = await opened();
    await userEvent.type(field(one.host), 'shrine');
    const contents = rows(one.host);
    await list(one.host, t('reader.side.bookmarks'));
    await userEvent.type(field(one.host), 'bog');
    const bookmarks = rows(one.host);
    await list(one.host, t('reader.side.highlights'));
    await userEvent.type(field(one.host), 'dragon');
    expect([contents, bookmarks, rows(one.host)]).toEqual([['The Mire', 'Sunken Shrine'], ['p. 5· Bog lights'], [t('reader.side.search.none')]]);
  });

  it('works in the side panel\'s sheet over the pages of a narrow panel', async () => {
    const one = await opened({ width: 534, height: 640, layout: 'single' });
    await userEvent.click(one.host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)!);
    await settle();
    const input = field(one.host);
    const [left, top, right, bottom] = box(input);
    // Where it takes no press, a click would wait for it for good.
    expect(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)).toBe(input);
    await userEvent.click(input);
    await userEvent.type(input, 'crypt');
    await settle();
    expect([document.activeElement === input, rows(one.host)]).toEqual([true, ['The Barrows', 'Crypt of the Wight']]);
  });

  it('works in a box of Atlas\'s DM screen, where Escape stays with the book', async () => {
    stage = await screenStage();
    const { pane, host } = stage.pane(1000, 700);
    act(() => void stage?.screens.show(stage!.sha256, host));
    for (let tries = 0; tries < 100 && !stage.job(); tries++) await settle(50);
    const job = stage.job();
    if (!job) throw new Error('no book');
    marked(job);
    await settle(600);
    const side = host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`);
    if (side) await userEvent.click(side);
    await settle();
    // A book without an outline opens its side panel on its pages.
    const bookmarks = [...host.querySelectorAll<HTMLElement>('.asi-reader-side__tabs button')].find((button) => button.textContent === t('reader.side.bookmarks'));
    if (bookmarks) await userEvent.click(bookmarks);
    await settle();
    const input = field(host);
    await userEvent.click(input);
    await userEvent.type(input, 'bog');
    const found = rows(host);
    let reached = 0;
    const count = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') reached++;
    };
    pane.addEventListener('keydown', count, { capture: false });
    await userEvent.keyboard('{Escape}');
    const cleared = [input.value, document.activeElement === input];
    await userEvent.keyboard('{Escape}');
    pane.removeEventListener('keydown', count);
    expect([found, cleared, host.contains(document.activeElement) && document.activeElement?.classList.contains('asi-book-spread'), reached]).toEqual([['p. 5· Bog lights'], ['', true], true, 0]);
  });
});

describe('the search of a side list (screenshots)', () => {
  for (const theme of ['dark', 'light'] as const) {
    it(`at rest and with text in each list, nothing found, the narrow sheet and a DM screen's box, ${theme}`, async () => {
      const shot = (name: string): Promise<unknown> => page.screenshot({ path: `__screenshots__/side-search-${name}-${theme}.png` });
      const one = await opened({}, theme);
      await shot('rest');
      await userEvent.type(field(one.host), 'hut');
      await away();
      await settle();
      await shot('contents');
      // The same, with what was found not set apart by weight: the maintainer's choice of the two.
      const plain = document.head.appendChild(document.createElement('style'));
      plain.textContent = '.asi-importer .asi-side-match { font-weight: inherit; }';
      await shot('contents-unmarked');
      plain.remove();
      await list(one.host, t('reader.side.bookmarks'));
      await userEvent.type(field(one.host), 'bog');
      await shot('bookmarks');
      await list(one.host, t('reader.side.highlights'));
      await userEvent.type(field(one.host), 'wight');
      await shot('highlights');
      await userEvent.clear(field(one.host));
      await userEvent.type(field(one.host), 'dragon');
      await shot('nothing');
      await book?.unmount();
      const narrow = await opened({ width: 534, height: 640, layout: 'single' }, theme);
      await userEvent.click(narrow.host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`)!);
      await userEvent.type(field(narrow.host), 'crypt');
      await settle();
      await shot('sheet');
      await book?.unmount();
      book = null;
      stage = await screenStage();
      const { host } = stage.pane(1000, 700, theme);
      act(() => void stage?.screens.show(stage!.sha256, host));
      for (let tries = 0; tries < 100 && !stage.job(); tries++) await settle(50);
      const job = stage.job();
      if (job) marked(job);
      await settle(600);
      const side = host.querySelector<HTMLElement>(`[aria-label="${t('reader.side.show')}"]`);
      if (side) await userEvent.click(side);
      await list(host, t('reader.side.bookmarks'));
      await userEvent.type(field(host), 'bog');
      await settle();
      await shot('dm-screen');
    });
  }
});
