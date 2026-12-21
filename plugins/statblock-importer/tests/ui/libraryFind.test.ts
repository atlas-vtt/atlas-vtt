// @vitest-environment jsdom
import '../support/obsidianDom';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { LibrarySearches } from '../../src/plugin/LibrarySearches';
import { offsetNumbers } from '../../src/read/pageNumbers';
import type { LibraryFindParts } from '../../src/ui/shelf/LibraryFindIn';
import { notedHighlight } from '../support/shelfRecords';
import { shaOf, shelfStage, until, type ShelfStage, type StageBook } from '../support/shelfStage';

/**
 * The search of the books' text in a box of Atlas's Books tab, as Atlas asks for it: the books of the collection shown
 * that hold the search, each with its best few results, in the box Atlas hands in, again in the same box as the query
 * changes.
 */

const MANY = Array.from({ length: 9 }, (_, at) => `The ${at + 1}th lantern of the codex.`);
const LIBRARY: readonly (StageBook & { readonly collection: string })[] = [
  { title: 'Amber Roads', collection: 'Monsters', pages: [['# Lantern Law', 'A lantern is lit at dusk.', 'No lantern burns by day.'], ['The lantern keeper sleeps.']], indexed: true },
  { title: 'Barrow Law', collection: 'Monsters', pages: [['One lantern stands in the barrow.']], indexed: true },
  { title: 'Cinder Court', collection: 'Monsters', pages: [['Ash and ember only.']], indexed: true },
  { title: 'Deep Lanterns', collection: 'Elsewhere', pages: [['A lantern of another collection.']], indexed: true },
  { title: 'Ember Codex', collection: 'Monsters', pages: [['Nothing here.'], MANY], indexed: true },
];

let shelves: ShelfStage | null = null;
let remove: (() => void) | null = null;

afterEach(() => {
  act(() => remove?.());
  remove = null;
  shelves?.shelf.release();
  shelves = null;
  document.body.replaceChildren();
});

interface Searching {
  readonly host: HTMLElement;
  readonly closed: ReturnType<typeof vi.fn>;
  readonly search: (query: string) => void;
  /** Each row mounted: its kind and what it says first (a book's name, a result's match, a heading's title, the row that shows more). */
  readonly rows: () => string[];
  readonly settled: () => Promise<void>;
}

async function searching(query: string, collection = 'Monsters', library: typeof LIBRARY = LIBRARY): Promise<Searching> {
  shelves = await shelfStage(library);
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  // Atlas's content, which scrolls, with its books over the box it hands in.
  const scroller = document.body.createDiv();
  scroller.style.overflowY = 'auto';
  Object.defineProperty(scroller, 'clientHeight', { value: 2000 });
  scroller.createDiv({ text: 'Atlas\'s books' });
  const host = scroller.createDiv();
  const closed = vi.fn();
  const listed = { books: library.map((book, at) => ({ sha256: shaOf(at), collectionId: book.collection })) };
  const books = { getSnapshot: () => listed, subscribe: () => () => undefined };
  const drawn = new Set([shaOf(0)]);
  const parts: LibraryFindParts = {
    shelf: shelves.shelf,
    library: books as never,
    covers: { getSnapshot: () => drawn, subscribe: () => () => undefined, src: (sha256) => `cover://${sha256}` },
    // Ember Codex prints its first page as page 11.
    numbers: (held) => (held.book.sha256 === shaOf(4) ? offsetNumbers(held.book.pageCount, 10) : null),
    closeManager: closed,
  };
  const searches = new LibrarySearches(parts);
  const search = (typed: string): void => act(() => {
    remove = searches.search(typed, collection, host);
  });
  search(query);
  const rows = (): string[] => [...host.querySelectorAll<HTMLElement>('.asi-library-find__row')].map((row) => {
    const said = row.querySelector('.asi-library-find__title, .asi-book-find__noted, mark, .asi-book-find__label, .asi-library-find__more')?.textContent ?? '';
    return `${row.dataset.kind ?? ''} ${said}`;
  });
  const settled = async (): Promise<void> => {
    await until(() => host.querySelector('.asi-library-find[data-stale]') === null && rows().length > 0);
    await act(() => new Promise<void>((done) => { setTimeout(done, 200); }));
  };
  return { host, closed, search, rows, settled };
}

describe('the search of the books\' text on Atlas\'s Books tab', () => {
  it('lists the books of the collection shown that hold the search, each with its count and its best few results, their match marked and their page named', async () => {
    const { host, rows, settled } = await searching('lantern');
    await settled();
    expect(host.classList.contains('asi-importer')).toBe(true);
    expect(host.querySelector('.asi-library-find__head h3')?.textContent).toBe(t('library.find.inText'));
    // Deep Lanterns is in another collection; Cinder Court holds nothing of it.
    expect(rows()).toEqual([
      'book Amber Roads', 'heading Lantern Law', 'text Lantern', 'text lantern', 'text lantern', 'text lantern',
      'book Barrow Law', 'text lantern',
      'book Ember Codex', 'text lantern', 'text lantern', 'text lantern', 'text lantern', 'text lantern', `more ${t('library.find.showAll', { count: 9 })}`,
    ]);
    expect(host.querySelector('.asi-library-find__count')?.textContent).toBe('15');
    const counts = [...host.querySelectorAll('.asi-library-find__row[data-kind="book"] .asi-book-find__tally')].map((tally) => tally.textContent);
    expect(counts).toEqual(['5', '1', '9']);
    expect(host.querySelector<HTMLImageElement>('.asi-library-find__row[data-kind="book"] img')?.getAttribute('src')).toBe(`cover://${shaOf(0)}`);
    // Ember Codex's lines are on its second page, which prints 12.
    const pages = [...host.querySelectorAll('.asi-library-find__row[data-kind="text"] .asi-book-find__page')].map((page) => page.textContent);
    expect(pages.slice(-5)).toEqual(Array(5).fill(t('book.find.page', { page: '12' })));
    expect(pages[0]).toBe(t('book.find.page', { page: '1' }));
  });

  it('keeps what it found, faded, in the same box while the next query is looked up, then shows that query\'s', async () => {
    const { host, rows, search, settled } = await searching('lantern');
    await settled();
    const list = host.querySelector('.asi-library-find__list');
    search('lantern keeper');
    expect(host.querySelector('.asi-library-find[data-stale]')).not.toBeNull();
    expect(rows()[0]).toBe('book Amber Roads');
    await settled();
    expect(rows()).toEqual(['book Amber Roads', 'text lantern keeper']);
    expect(host.querySelector('.asi-library-find__list')).toBe(list);
  });

  it('lists all of a book\'s results at its row that shows more, and its best few again at the same row', async () => {
    const { host, rows, settled } = await searching('lantern');
    await settled();
    const more = (): HTMLElement | null => host.querySelector('.asi-library-find__row[data-kind="more"]');
    act(() => more()?.click());
    await until(() => rows().filter((row) => row.startsWith('text')).length === 14);
    expect(rows().at(-1)).toBe(`more ${t('library.find.showFewer')}`);
    act(() => more()?.click());
    await until(() => rows().filter((row) => row.startsWith('text')).length === 10);
    expect(rows().at(-1)).toBe(`more ${t('library.find.showAll', { count: 9 })}`);
  });

  it('closes Atlas\'s asset manager and opens the book at a result pressed, handing its search the query and the result', async () => {
    const { host, closed, settled } = await searching('lantern');
    await settled();
    act(() => host.querySelectorAll<HTMLElement>('.asi-library-find__row[data-kind="text"]')[4]?.click());
    expect(closed).toHaveBeenCalledTimes(1);
    expect(shelves?.shown).toEqual([shaOf(1)]);
    const handed = shelves?.shelf.take(shaOf(1));
    expect([handed?.query, handed?.hit?.kind, handed?.hit?.page]).toEqual(['lantern', 'text', 0]);
  });

  it('lists the notes on a book\'s highlights that hold the search first under the book, a book with such notes alone too, and opens one pressed with its note', async () => {
    const noted = LIBRARY.map((book, at) => (at === 1 ? { ...book, highlights: [notedHighlight('keeper', 0, 'Ask the lantern keeper.', { text: 'One lantern' })] } : at === 2 ? { ...book, highlights: [notedHighlight('ash', 0, 'Lantern oil hidden here.', { name: 'Oil', text: 'Ash and ember' })] } : book));
    const { host, closed, rows, settled } = await searching('lantern', 'Monsters', noted);
    await settled();
    expect(rows().slice(6, 11)).toEqual(['book Barrow Law', 'note Ask the lantern keeper.One lantern', 'text lantern', 'book Cinder Court', 'note Lantern oil hidden here.Oil']);
    expect([...host.querySelectorAll('.asi-library-find__row[data-kind="note"] .asi-book-find__page')].map((page) => page.textContent)).toEqual([t('book.find.page', { page: '1' }), t('book.find.page', { page: '1' })]);
    expect(rows().at(-1)).toBe(`more ${t('library.find.showAll', { count: 9 })}`);
    act(() => host.querySelectorAll<HTMLElement>('.asi-library-find__row[data-kind="note"]')[1]?.click());
    const handed = shelves?.shelf.take(shaOf(2));
    expect([closed.mock.calls.length, shelves?.shown, handed?.query, handed?.hit?.kind, handed?.hit?.kind === 'note' ? handed.hit.id : null]).toEqual([1, [shaOf(2)], 'lantern', 'note', 'ash']);
  });

  it('walks its rows with the arrow keys once it has the focus, and opens the current one at Enter: a book on its own list', async () => {
    const { host, closed, settled } = await searching('lantern');
    await settled();
    const list = host.querySelector<HTMLElement>('.asi-library-find__list');
    const press = (key: string): void => act(() => void list?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    press('ArrowDown');
    press('End');
    press('Home');
    press('ArrowDown');
    press('ArrowDown');
    expect(host.querySelector('[aria-selected="true"] mark')?.textContent).toBe('Lantern');
    press('ArrowUp');
    press('ArrowUp');
    expect(list?.getAttribute('aria-activedescendant')).toBe(host.querySelector('[aria-selected="true"]')?.id);
    press('Enter');
    expect([closed.mock.calls.length, shelves?.shown, shelves?.shelf.take(shaOf(0))?.hit]).toEqual([1, [shaOf(0)], null]);
  });

  it('says why it lists nothing: too short a query, nothing found, no books in the collection', async () => {
    const notes = (host: HTMLElement): (string | null)[] => [...host.querySelectorAll('.asi-book-find__note')].map((note) => note.textContent);
    const short = await searching('l');
    expect(notes(short.host)).toEqual([t('library.find.typeMore')]);
    short.search('zeppelin');
    await until(() => notes(short.host).includes(t('library.find.nothing')));
    expect(short.rows()).toEqual([]);
    act(() => remove?.());
    shelves?.shelf.release();
    const none = await searching('lantern', 'Empty');
    expect(notes(none.host)).toEqual([t('book.find.noBooks')]);
  });

  it('is taken away by its remover, and leaves Atlas\'s box as it was', async () => {
    const { host, settled } = await searching('lantern');
    await settled();
    act(() => remove?.());
    remove = null;
    expect([host.childElementCount, host.className]).toEqual([0, '']);
  });
});
