// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { FOUND_FADE_MS, FOUND_HOLD_MS } from '../../src/ui/read/find/useFoundMarks';
import { findBook, mountFind, type FindBook, type FindStage } from '../support/findStage';

/**
 * A book of six pages about a lantern: a contents entry that only holds the word inside another, a page set with the
 * word as its heading, and lines of text on three pages.
 */
const LANTERN = [
  ['Someone carried a lantern down the narrow passage.', 'The lantern went out at the second stair.'],
  ['Nothing of note.'],
  ['A keeper trims the lantern at dusk.'],
  ['# Lantern', 'Ordinary running body text describing the cave in detail.'],
  ['Nothing of note.'],
  ['The last lantern hangs over the gate.', 'No lantern burns past midnight.'],
];
const OUTLINE = [{ title: 'Of Blacklanterns', page: 4, top: 80, children: [] }];

let stage: FindStage | null = null;
let book: FindBook | null = null;

async function searched(pages: readonly (readonly string[])[], query: string, options: Parameters<typeof findBook>[1] = {}): Promise<FindStage> {
  book = findBook(pages, options);
  const opened = mountFind(book.session, { read: true });
  stage = opened;
  opened.pressFind();
  opened.type(query);
  await opened.wait();
  // The book read as far as it is let, and something said of the query: its results, or the line that there are none.
  const { index } = book;
  await opened.until(() => index.getProgress().phase !== 'loading' && (options.hold !== undefined || index.getProgress().phase !== 'indexing'));
  if (query.length > 1) await opened.until(() => opened.count() !== null || opened.note() !== null);
  await opened.wait(100);
  return opened;
}

afterEach(() => {
  stage?.unmount();
  stage = null;
  book?.index.dispose();
  book = null;
  document.body.replaceChildren();
});

describe('what the search lists', () => {
  it('sets the titles first, the closest match leading, then the text\'s lines under their pages with their counts', async () => {
    const found = await searched(LANTERN, 'lantern', { outline: OUTLINE });
    expect(found.rows()).toEqual([
      ['section', 'Headings', '2'],
      ['heading', 'Lantern', 'p. 4'],
      ['contents', 'Of Blacklanterns', 'p. 5'],
      ['section', 'Text', '6'],
      ['page', 'Page 1', '2'],
      ['text', 'lantern'],
      ['text', 'lantern'],
      ['page', 'Page 3', '1'],
      ['text', 'lantern'],
      ['page', 'Page 4', '1'],
      ['text', 'Lantern'],
      ['page', 'Page 6', '2'],
      ['text', 'lantern'],
      ['text', 'lantern'],
    ]);
    expect([found.current(), found.count()]).toEqual(['Lanternp. 4', '1 of 8']);
  });

  it('goes to the title on Enter, marks it on its page, and keeps the search with its list put away', async () => {
    const found = await searched(LANTERN, 'lantern', { outline: OUTLINE });
    found.press('Enter');
    expect(found.places).toEqual([{ page: 3, top: 100 }]);
    expect(found.marks.at(-1)).toEqual({ query: 'lantern', hit: { page: 3, index: 0, line: 0, rects: [[54, 100, 320, 112]] }, also: [], since: expect.any(Number) });
    expect([found.field()?.value, document.activeElement === found.field(), found.host.querySelector('[role="listbox"]'), found.count()]).toEqual(['lantern', true, null, '1 of 8']);
  });

  it('goes on to the next result at each Enter, across pages and around the end, and back on Shift+Enter', async () => {
    const found = await searched(LANTERN, 'lantern');
    const walked: string[] = [];
    const step = (shift = false): void => {
      found.press('Enter', shift);
      walked.push(`${found.places.at(-1)?.page} ${found.count()}`);
    };
    for (let times = 0; times < 4; times++) step();
    step(true);
    for (let times = 0; times < 5; times++) step();
    expect(walked).toEqual(['3 1 of 7', '0 2 of 7', '0 3 of 7', '2 4 of 7', '0 3 of 7', '2 4 of 7', '3 5 of 7', '5 6 of 7', '5 7 of 7', '3 1 of 7']);
    expect(found.marks.at(-2)?.hit).toMatchObject({ page: 5, line: 1 });
  });

  it('steps with the field\'s own buttons as Enter and Shift+Enter do, and closes with its close button', async () => {
    const found = await searched(LANTERN, 'lantern');
    const click = (label: string): void => void found.host.querySelector<HTMLElement>(`[aria-label="${label}"]`)?.click();
    found.press('Enter');
    click(t('book.find.next'));
    await found.wait(0);
    click(t('book.find.next'));
    await found.wait(0);
    click(t('book.find.previous'));
    await found.wait(0);
    expect([found.places.map((place) => place.page), found.count()]).toEqual([[3, 0, 0, 0], '2 of 7']);
    click(t('book.find.close'));
    await found.wait(0);
    expect([found.field(), found.marks.at(-1)]).toEqual([null, null]);
  });

  it('walks the list with the arrow keys without going anywhere, then goes to the result Enter is pressed on', async () => {
    const found = await searched(LANTERN, 'lantern');
    found.press('ArrowDown');
    found.press('ArrowDown');
    expect([found.current()?.includes('went out at the second stair'), found.count(), found.places, document.activeElement === found.field()]).toEqual([true, '3 of 7', [], true]);
    found.press('Enter');
    expect([found.places.map((place) => place.page), found.marks.at(-1)?.hit]).toEqual([[0], expect.objectContaining({ page: 0, line: 1 })]);
  });

  it('has one current result for the pointer and the keys: a pointer that moves onto a result makes it the current one, one that rests takes nothing back', async () => {
    const found = await searched(LANTERN, 'lantern');
    const selected = (): number => found.host.querySelectorAll('[role="option"][aria-selected="true"]').length;
    // Where the pointer is first seen says nothing of a move; from there to another place is one.
    found.point('trims the', 10, 100);
    expect([found.count(), selected()]).toEqual(['1 of 7', 1]);
    found.point('trims the', 12, 104);
    expect([found.count(), found.current()?.includes('trims the'), selected()]).toEqual(['4 of 7', true, 1]);
    found.press('ArrowDown');
    // The list sends the same place again as it scrolls under the pointer at rest: the keys keep their result.
    found.point('trims the', 12, 104);
    expect([found.count(), selected(), found.places]).toEqual(['5 of 7', 1, []]);
    found.point('went out', 12, 70);
    found.press('Enter');
    expect([found.count(), found.places.map((place) => place.page)]).toEqual(['3 of 7', [0]]);
  });

  it('marks the query\'s matches as typed, sets one apart from a result gone to, anew at the next, and no longer once they have faded or the search closes', async () => {
    const found = await searched(LANTERN, 'lantern');
    expect(found.marks.at(-1)).toEqual({ query: 'lantern', hit: null, also: [], since: null });
    found.press('Enter');
    const first = found.marks.at(-1);
    expect(first).toMatchObject({ query: 'lantern', hit: { page: 3 } });
    await found.wait(400);
    found.press('Enter');
    const second = found.marks.at(-1);
    expect(second).toMatchObject({ query: 'lantern', hit: { page: 0, line: 0 } });
    expect((second?.since ?? 0) - (first?.since ?? 0)).toBeGreaterThanOrEqual(350);
    // Its time runs from the second: after the first's time it still stands, after its own it is gone.
    await found.wait(FOUND_HOLD_MS + FOUND_FADE_MS - 300);
    expect(found.marks.at(-1)).toBe(second);
    await found.wait(600);
    expect([found.marks.at(-1), found.field()?.value, found.count()]).toEqual([null, 'lantern', '2 of 7']);
    found.press('Enter');
    expect(found.marks.at(-1)).toMatchObject({ hit: { page: 0, line: 1 } });
    found.type('lanter');
    expect(found.marks.at(-1)).toMatchObject({ hit: null, since: null });
    await found.wait();
    expect(found.marks.at(-1)).toMatchObject({ query: 'lanter', hit: null, since: null });
    found.press('Enter');
    expect(found.marks.at(-1)).not.toBeNull();
    found.press('Escape');
    expect(found.marks.at(-1)).toBeNull();
  });

  it('gives Home and End to the list once it is walked, and leaves them to the caret before', async () => {
    const found = await searched(LANTERN, 'lantern');
    expect([found.press('End'), found.count()]).toEqual([false, '1 of 7']);
    found.press('ArrowDown');
    expect([found.press('End'), found.count()]).toEqual([true, '7 of 7']);
    expect([found.press('Home'), found.count(), found.current()]).toEqual([true, '1 of 7', 'Lanternp. 4']);
    found.type('lanter');
    await found.wait();
    expect(found.press('End')).toBe(false);
  });

  it('brings the list back on the result it stands on, at a press of an arrow key after one was gone to', async () => {
    const found = await searched(LANTERN, 'lantern');
    found.press('Enter');
    found.press('Enter');
    expect(found.host.querySelector('[role="listbox"]')).toBeNull();
    found.press('ArrowDown');
    expect([found.host.querySelector('[role="listbox"]') !== null, found.current()?.startsWith('Someone carried a lantern'), found.count()]).toEqual([true, true, '2 of 7']);
  });

  it('mounts only the rows in view of a word found on hundreds of lines, and counts them all', async () => {
    const found = await searched(Array.from({ length: 40 }, (_, page) => Array.from({ length: 12 }, (_, line) => `The lantern of stair ${page * 12 + line} is lit.`)), 'lantern');
    await found.until(() => found.count() === '1 of 480');
    expect(found.count()).toBe('1 of 480');
    expect(found.host.querySelectorAll('.asi-book-find__row').length).toBeLessThan(60);
    expect(found.rows()[0]).toEqual(['section', 'Text', '480']);
  });
});

describe('what the search says where it has nothing to list', () => {
  it('shows no list and no count for nothing typed and for a single character', async () => {
    const found = await searched(LANTERN, '');
    expect([found.host.querySelector('.asi-book-find__results'), found.count()]).toEqual([null, null]);
    found.type('l');
    await found.wait();
    expect([found.host.querySelector('.asi-book-find__results'), found.count(), found.marks.at(-1)]).toEqual([null, null, null]);
  });

  it('says in one line that nothing was found', async () => {
    const found = await searched(LANTERN, 'zeppelin');
    expect([found.rows(), found.note(), found.count()]).toEqual([[], t('book.find.nothing'), null]);
  });

  it('says why a scanned book\'s text is not searched, under the page a number names', async () => {
    const found = await searched(Array.from({ length: 6 }, () => []), 'page 3');
    expect([found.rows(), found.note()]).toEqual([[['page', 'Go to page 3']], t('book.find.scanned')]);
  });

  it('says why a book whose text may not be copied is not searched', async () => {
    const found = await searched(LANTERN, 'lantern', { restricted: true });
    expect([found.rows(), found.note()]).toEqual([[], t('book.find.restricted')]);
  });

  it('lists what a book still being read has given so far, says how far it is, and keeps the current result as pages come before it', async () => {
    const pages = Array.from({ length: 40 }, (_, page) => [page % 2 === 1 ? `A lantern on page ${page + 1}.` : 'Nothing of note.']);
    const found = await searched(pages, 'lantern', { hold: 12 });
    const before = found.rows().filter((row) => row[0] === 'page').length;
    expect(found.note()).toMatch(/^Reading the book… \d+%$/);
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(20);
    // Up from the first is the last so far: the line on the book's last page, which the index reads among its first.
    found.press('ArrowUp');
    expect(found.count()).toBe(`${before} of ${before}`);
    book?.release();
    await found.wait(600);
    await found.until(() => found.note() === null);
    expect([found.note(), found.count()]).toEqual([null, '20 of 20']);
  });
});
