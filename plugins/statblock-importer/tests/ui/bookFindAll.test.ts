// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { TooltipProvider } from '../../src/ui/common/primitives';
import { ShelfFind } from '../../src/ui/shelf/ShelfFind';
import { findBook, mountFind, type FindBook, type FindStage } from '../support/findStage';
import { shaOf, shelfStage, until, type ShelfStage, type StageBook } from '../support/shelfStage';

/** The book the search is opened in, and two others of the library that hold the lantern; a fourth holds nothing of it. */
const HERE = [['# Lantern', 'The lantern of this book hangs here.'], ['Nothing of note.']];
const LIBRARY: StageBook[] = [
  { title: 'This Book', pages: HERE, indexed: true },
  { title: 'Amber Roads', pages: [['# Lantern Law', 'A lantern is lit at dusk.', 'No lantern burns by day.'], ['The lantern keeper sleeps.']], indexed: true },
  { title: 'Barrow Law', pages: [['One lantern stands in the barrow.']], indexed: true },
  { title: 'Cinder Court', pages: [['Ash and ember only.']], indexed: true },
];

const stages: FindStage[] = [];
let books: FindBook[] = [];
let shelves: ShelfStage | null = null;

/** The search of the library's book `at`, opened and typed into; all books are searched where `all`. */
async function searching(at: number, query: string, all: boolean, library: readonly StageBook[] = LIBRARY): Promise<FindStage> {
  shelves ??= await shelfStage(library);
  const book = findBook(library[at]?.pages ?? [], { fields: { shelf: shelves.shelf, sha256: shaOf(at) } });
  books.push(book);
  shelves.live.set(shaOf(at), book.index);
  const stage = mountFind(book.session, { read: true });
  stages.push(stage);
  if (query === '') return stage;
  stage.pressFind();
  stage.type(query);
  if (all) act(() => stage.host.querySelector<HTMLElement>(`[aria-label="${t('book.find.allBooks')}"]`)?.click());
  await stage.wait();
  const { shelf } = shelves;
  await stage.until(() => stage.count() !== null && (!all || (shelf.getSnapshot().reading === 0 && stage.rows().some((row) => row[0] === 'book'))));
  await stage.wait(150);
  return stage;
}

afterEach(() => {
  for (const stage of stages.splice(0)) stage.unmount();
  for (const book of books) book.index.dispose();
  books = [];
  shelves?.shelf.setAllBooks(false);
  shelves?.shelf.release();
  shelves = null;
  document.body.replaceChildren();
});

describe('a book\'s search of all books', () => {
  it('lists this book alone until the switch is on, then the other books that hold the search under it, each with its count and its best few', async () => {
    const one = await searching(0, 'lantern', false);
    expect(one.rows().map((row) => row[0])).toEqual(['section', 'heading', 'section', 'page', 'text', 'text']);
    const all = await searching(0, 'lantern', true);
    // A book's title on its page is a heading and a line of its text: Amber Roads holds five results, of which the title leads.
    expect(all.rows().slice(6)).toEqual([
      ['section', 'Other books', '2'],
      ['book', 'Amber Roads', '5'],
      ['heading', 'Lantern Law', 'p. 1'],
      ['text', 'Lantern'],
      ['text', 'lantern'],
      ['text', 'lantern'],
      ['text', 'lantern'],
      ['book', 'Barrow Law', '1'],
      ['text', 'lantern'],
    ]);
    expect([all.count(), all.note()]).toEqual(['1 of 11', null]);
    // A line of another book says its page itself: it stands under no page's head.
    expect([...all.host.querySelectorAll('.asi-book-find__hit[data-in-book][data-kind="text"] .asi-book-find__page')].map((page) => page.textContent)).toEqual(['p. 1', 'p. 1', 'p. 1', 'p. 2', 'p. 1']);
    expect(all.host.querySelector(`[aria-label="${t('book.find.thisBook')}"]`)?.getAttribute('aria-pressed')).toBe('true');
  });

  it('opens the other book at a press on its result and hands its search the query and the result, while this book\'s search stands', async () => {
    const here = await searching(0, 'lantern', true);
    act(() => [...here.host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-in-book][data-kind="text"]')][3]?.click());
    expect([shelves?.shown, here.places, here.field()?.value]).toEqual([[shaOf(1)], [], 'lantern']);
    const handed = shelves?.shelf.take(shaOf(1));
    expect([handed?.query, handed?.hit?.kind, handed?.hit?.page]).toEqual(['lantern', 'text', 1]);
  });

  it('opens on what was handed: the query in its field, the result gone to with its marks, and Enter going on from it', async () => {
    const there = await searching(1, '', false);
    const from = await searching(0, 'lantern', true);
    // Amber Roads's second line of text: "A lantern is lit at dusk.", the page's second line.
    act(() => [...from.host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-in-book][data-kind="text"]')][1]?.click());
    await there.until(() => there.count() !== null);
    await there.wait(500);
    expect([there.field()?.value, there.places.map((place) => place.page), there.marks.at(-1)?.query, there.marks.at(-1)?.hit?.line]).toEqual(['lantern', [0], 'lantern', 1]);
    // It stands on the result that was pressed, the third of its own five; the other books' follow, as all books are still searched.
    expect([there.host.querySelector('[role="listbox"]'), there.count()]).toEqual([null, '3 of 11']);
    there.press('Enter');
    expect([there.places.length, there.marks.at(-1)?.hit?.line, there.count()]).toEqual([2, 2, '4 of 11']);
  });

  it('opens a book pressed by its name on that book\'s own list of results', async () => {
    const there = await searching(2, '', false);
    const from = await searching(0, 'lantern', true);
    act(() => [...from.host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-kind="book"]')][1]?.click());
    await there.until(() => there.count() === '1 of 11');
    expect([shelves?.shown, there.field()?.value, there.places, there.host.querySelector('[role="listbox"]') !== null, there.count(), there.current()?.includes('One lantern')]).toEqual([[shaOf(2)], 'lantern', [], true, '1 of 11', true]);
  });
});

describe('books that are still being read, and what forgives', () => {
  it('lists what the read books hold, says how many are still being read, and says a scanned book once', async () => {
    const library: StageBook[] = [LIBRARY[0]!, { ...LIBRARY[1]!, indexed: false }, { title: 'Scan', pages: [[], []] }, { ...LIBRARY[2]!, indexed: true }];
    const held = await shelfStage(library, { hold: true });
    shelves = held;
    const stage = await (async () => {
      const book = findBook(HERE, { fields: { shelf: held.shelf, sha256: shaOf(0) } });
      books.push(book);
      held.live.set(shaOf(0), book.index);
      const mounted = mountFind(book.session, { read: true });
      stages.push(mounted);
      mounted.pressFind();
      mounted.type('lantern');
      act(() => mounted.host.querySelector<HTMLElement>(`[aria-label="${t('book.find.allBooks')}"]`)?.click());
      return mounted;
    })();
    const notes = (): (string | null)[] => [...stage.host.querySelectorAll('.asi-book-find__note')].map((note) => note.textContent);
    await stage.until(() => stage.rows().some((row) => row[0] === 'book') && notes().length > 0);
    expect([stage.rows().filter((row) => row[0] === 'book').map((row) => row[1]), notes()]).toEqual([['Barrow Law'], ['2 books still being read']]);
    held.release();
    await stage.until(() => stage.rows().filter((row) => row[0] === 'book').length === 2 && held.shelf.getSnapshot().reading === 0);
    await stage.wait(200);
    expect([stage.rows().filter((row) => row[0] === 'book').map((row) => row[1]), notes()]).toEqual([['Amber Roads', 'Barrow Law'], ['1 book is scanned and has no text to search.']]);
  });

  it('sets what holds only a word one letter off under its own heading, after everything found as typed, and marks what was found', async () => {
    const pages = [['# Thornwake', 'The road to Thornwake is long.'], ['A thorn in the wake of it.']];
    const book = findBook(pages);
    books.push(book);
    const stage = mountFind(book.session, { read: true });
    stages.push(stage);
    stage.pressFind();
    stage.type('thornwaek');
    await stage.until(() => stage.count() !== null);
    expect(stage.rows()).toEqual([['section', 'Similar words', '3'], ['heading', 'Thornwake', 'p. 1'], ['page', 'Page 1', '2'], ['text', 'Thornwake'], ['text', 'Thornwake']]);
    stage.press('Enter');
    expect(stage.marks.at(-1)).toMatchObject({ query: 'thornwaek', also: ['thornwake'], hit: { page: 0 } });
  });
});

describe('the search of all books on its own', () => {
  let root: Root | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
  });

  async function alone(library: readonly StageBook[]): Promise<{ host: HTMLElement; done: string[]; type: (text: string) => void; press: (key: string) => void; rows: () => (string | undefined)[][] }> {
    shelves = await shelfStage(library);
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.body.appendChild(document.createElement('div'));
    const done: string[] = [];
    root = createRoot(host);
    const { shelf } = shelves;
    act(() => root?.render(React.createElement(TooltipProvider, { children: React.createElement(ShelfFind, { shelf, onDone: () => void done.push('done') }) })));
    const field = (): HTMLInputElement => host.querySelector<HTMLInputElement>('input') ?? document.createElement('input');
    return {
      host, done,
      type: (text) => act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field(), text);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      }),
      press: (key) => act(() => void field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))),
      rows: () => [...host.querySelectorAll<HTMLElement>('.asi-book-find__hit')].map((row) => [row.dataset.kind, row.querySelector('.asi-book-find__label')?.textContent ?? row.querySelector('mark')?.textContent ?? '']),
    };
  }

  it('lists the books that hold what is typed with their best few, opens the one Enter is pressed on, and is done', async () => {
    const search = await alone(LIBRARY);
    expect(document.activeElement).toBe(search.host.querySelector('input'));
    search.type('lantern');
    await until(() => search.rows().length >= 12);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));
    // The books whose title begins with what is typed lead, by name; then the book that only holds it in its text.
    expect(search.rows().map((row) => row.join(' '))).toEqual(['book Amber Roads', 'heading Lantern Law', 'text Lantern', 'text lantern', 'text lantern', 'text lantern', 'book This Book', 'heading Lantern', 'text Lantern', 'text lantern', 'book Barrow Law', 'text lantern']);
    expect(search.host.querySelector('.asi-book-find__section')).toBeNull();
    search.press('ArrowDown');
    search.press('ArrowDown');
    search.press('Enter');
    expect([shelves?.shown, search.done, shelves?.shelf.take(shaOf(1))?.hit?.kind]).toEqual([[shaOf(1)], ['done'], 'text']);
  });

  it('says that there are no books where the library has none, and that nothing was found where no book holds what is typed', async () => {
    const empty = await alone([]);
    expect(empty.host.querySelector('.asi-book-find__note')?.textContent).toBe(t('book.find.noBooks'));
    act(() => root?.unmount());
    shelves?.shelf.release();
    const search = await alone(LIBRARY);
    search.type('zeppelin');
    const notes = (): (string | null)[] => [...search.host.querySelectorAll('.asi-book-find__note')].map((note) => note.textContent);
    await until(() => notes().includes(t('book.find.nothing')));
    expect([search.rows(), notes()]).toEqual([[], [t('book.find.nothing')]]);
  });
});
