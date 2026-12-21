import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseSearchQuery } from '../../src/read/searchQuery';
import { searchShelfBook, shelfOrder, Slices, type ShelfBookResult } from '../../src/shelf/shelfSearch';
import type { Shelf } from '../../src/shelf/Shelf';
import { shaOf, shelfStage, until, type StageBook } from '../support/shelfStage';

const page = (word: string, lines = 3): string[] => Array.from({ length: lines }, (_, at) => `The ${word} keeper walks line ${at + 1}.`);
const book = (title: string, word: string, more: Partial<StageBook> = {}): StageBook => ({ title, pages: [page(word), page(word), page('ridge')], ...more });
const settled = (shelf: Shelf): boolean => shelf.getSnapshot().reading === 0 && shelf.getSnapshot().loading === 0 && shelf.getSnapshot().books.length > 0;

/** What every book of the shelf answers to `text`, the leading book first. */
async function answers(shelf: Shelf, text: string): Promise<ShelfBookResult[]> {
  const found: ShelfBookResult[] = [];
  const slices = new Slices(new AbortController().signal);
  for (const held of shelf.getSnapshot().books) {
    const result = await searchShelfBook(held, parseSearchQuery(text), slices);
    if (result && result !== 'stopped') found.push(result);
  }
  return found.sort(shelfOrder);
}

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the library\'s books held for one search', () => {
  it('reads a book opened before from the index kept of it, and opens no PDF for it', async () => {
    const stage = await shelfStage([book('Amber Roads', 'lantern', { indexed: true }), book('Barrow Law', 'lantern', { indexed: true })]);
    const release = stage.shelf.hold();
    await until(() => settled(stage.shelf));
    expect([stage.opened, stage.shelf.getSnapshot().books.map((held) => held.book.title), stage.shelf.getSnapshot().reading]).toEqual([[], ['Amber Roads', 'Barrow Law'], 0]);
    expect((await answers(stage.shelf, 'lantern')).map((found) => [found.title, found.count])).toEqual([['Amber Roads', 6], ['Barrow Law', 6]]);
    release();
    stage.shelf.release();
  });

  it('reads the books never read before two at a time, says how many are still being read, and keeps what it read', async () => {
    const stage = await shelfStage(Array.from({ length: 5 }, (_, at) => book(`Book ${at}`, 'lantern')), { hold: true });
    const release = stage.shelf.hold();
    await until(() => stage.open.size === 2 && stage.shelf.getSnapshot().reading === 5);
    await new Promise((done) => setTimeout(done, 60));
    expect([stage.open.size, stage.opened.length, stage.shelf.getSnapshot().reading]).toEqual([2, 2, 5]);
    stage.release();
    await until(() => settled(stage.shelf));
    expect([stage.mostOpen(), stage.opened.length, stage.open.size, stage.disk.size, stage.shelf.getSnapshot().reading]).toEqual([2, 5, 0, 5, 0]);
    expect((await answers(stage.shelf, 'lantern')).length).toBe(5);
    release();
    stage.shelf.release();
    // Held again, the books are read from what was kept: no PDF is opened a second time.
    const again = stage.shelf.hold();
    await until(() => settled(stage.shelf));
    expect(stage.opened.length).toBe(5);
    again();
    stage.shelf.release();
  });

  it('stops reading and closes the PDFs it had open once the search closes', async () => {
    const stage = await shelfStage(Array.from({ length: 4 }, (_, at) => book(`Book ${at}`, 'lantern')), { hold: true });
    const release = stage.shelf.hold();
    await until(() => stage.open.size === 2);
    release();
    stage.release();
    await new Promise((done) => setTimeout(done, 80));
    expect([stage.open.size, stage.opened.length, stage.disk.size, stage.shelf.getSnapshot().reading]).toEqual([0, 2, 0, 0]);
    stage.shelf.release();
  });

  it('counts a scanned book once, as it is found, and passes over a book whose PDF is gone or may not be copied from', async () => {
    const scanned: StageBook = { title: 'Scan', pages: [[], [], []] };
    const stage = await shelfStage([book('Amber Roads', 'lantern'), scanned, book('Gone', 'lantern', { gone: true }), book('Locked', 'lantern', { restricted: true })]);
    const release = stage.shelf.hold();
    await until(() => settled(stage.shelf) && stage.disk.size === 2 && stage.shelf.getSnapshot().scanned === 1);
    const first = stage.shelf.getSnapshot();
    expect([first.scanned, first.reading, first.books.map((held) => held.book.title), stage.disk.get(shaOf(1))?.scanned]).toEqual([1, 0, ['Amber Roads', 'Scan'], true]);
    expect((await answers(stage.shelf, 'lantern')).map((found) => found.title)).toEqual(['Amber Roads']);
    release();
    stage.shelf.release();
    const opened = stage.opened.length;
    const again = stage.shelf.hold();
    await until(() => settled(stage.shelf));
    // The scanned book is known from disk now: it is neither opened nor counted again; the two that could not be read are not tried again.
    expect([stage.shelf.getSnapshot().scanned, stage.opened.length]).toEqual([0, opened]);
    again();
    stage.shelf.release();
  });

  it('follows the library: a book added is held, one forgotten is let go', async () => {
    const stage = await shelfStage([book('Amber Roads', 'lantern', { indexed: true }), book('Barrow Law', 'lantern', { indexed: true })]);
    const release = stage.shelf.hold();
    await until(() => settled(stage.shelf));
    stage.setBooks(stage.books.slice(0, 1));
    await until(() => stage.shelf.getSnapshot().books.length === 1);
    expect(stage.shelf.getSnapshot().books.map((held) => held.book.title)).toEqual(['Amber Roads']);
    release();
    stage.shelf.release();
    expect(stage.shelf.getSnapshot().books).toEqual([]);
  });

  it('hands a search to the book it opens, once, to whoever takes it first', async () => {
    const stage = await shelfStage([book('Amber Roads', 'lantern', { indexed: true })]);
    const told: string[] = [];
    const off = stage.shelf.onHandover(shaOf(0), () => told.push('told'));
    stage.shelf.open(shaOf(0), { query: 'lantern', hit: null, alike: [] });
    expect([stage.shown, told, stage.shelf.take(shaOf(0))?.query, stage.shelf.take(shaOf(0))]).toEqual([[shaOf(0)], ['told'], 'lantern', null]);
    off();
  });
});

describe('one book\'s answer to a search of all books', () => {
  const pages = [
    ['# Lantern Law', ...page('lantern', 4)],
    ...Array.from({ length: 30 }, () => page('lantern', 6)),
    ['A lanterm stands here.'],
  ];

  it('counts every title and line that holds the search and shows the book\'s best few, titles first, and as an index lists them, a line a page', async () => {
    const stage = await shelfStage([{ title: 'Amber Roads', pages, indexed: true }, book('Ridge Book', 'ridge', { indexed: true })]);
    const release = stage.shelf.hold();
    await until(() => settled(stage.shelf));
    const [found, ...others] = await answers(stage.shelf, 'lantern');
    expect(others).toEqual([]);
    expect([found?.title, found?.count, found?.tier, found?.top.map((hit) => `${hit.kind} ${hit.page}`)]).toEqual(['Amber Roads', 1 + 5 + 180, 0, ['heading 0', 'text 0', 'text 0', 'text 0', 'text 0']]);
    // The title's own line is the title's; each page's lines are counted beside the line that stands for them.
    expect([found?.byPage.map((hit) => `${hit.kind} ${hit.page}`), [...found?.pageLines ?? []], found?.shown]).toEqual([
      ['heading 0', 'text 0', 'text 1', 'text 2', 'text 3'], [[0, 4], [1, 6], [2, 6], [3, 6]], 1 + 5 + 3 * 6,
    ]);
    release();
    stage.shelf.release();
  });

  it('lists the books that hold the words as typed before those that hold only a word one letter off', async () => {
    const stage = await shelfStage([{ title: 'Amber Roads', pages: [['The lanterm is out.']], indexed: true }, { title: 'Zenith', pages: [['A lantern burns.']], indexed: true }]);
    const release = stage.shelf.hold();
    await until(() => settled(stage.shelf));
    expect((await answers(stage.shelf, 'lantern')).map((found) => [found.title, found.tier, found.alike])).toEqual([['Zenith', 1, []], ['Amber Roads', 2, ['lanterm']]]);
    release();
    stage.shelf.release();
  });
});
