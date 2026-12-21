// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { findBook, mountFind, type FindBook, type FindStage } from '../support/findStage';
import { shaOf, shelfStage, type ShelfStage } from '../support/shelfStage';

/** Six pages: the gate stands on the second, the fourth and the fifth, so the spread of the fourth and fifth holds two of three. */
const GATE = ['Nothing here', 'Open the old gate at night', 'Nothing here', 'The gate is shut', 'A gate of iron', 'Nothing here'].map((line) => [line]);

const stages: FindStage[] = [];
const books: FindBook[] = [];
let shelves: ShelfStage | null = null;

afterEach(() => {
  for (const stage of stages.splice(0)) stage.unmount();
  for (const book of books.splice(0)) book.index.dispose();
  shelves?.shelf.setAllBooks(false);
  shelves?.shelf.release();
  shelves = null;
  document.body.replaceChildren();
});

function open(options: Parameters<typeof mountFind>[1] = {}, book: FindBook = findBook(GATE)): FindStage {
  books.push(book);
  const stage = mountFind(book.session, { read: true, ...options });
  stages.push(stage);
  return stage;
}

/** The pages the list's lines stand under, as their heads name them. */
const pagesListed = (stage: FindStage): string[] => stage.rows().filter((row) => row[0] === 'page').map((row) => row[1] ?? '');

async function searched(stage: FindStage, query: string): Promise<void> {
  stage.type(query);
  await stage.wait();
  await stage.until(() => stage.count() !== null);
}

describe('F: the search held to the pages in view', () => {
  it('opens the field focused and named for the spread in view, with no results list; Enter and Shift+Enter step its pages\' matches', async () => {
    const stage = open({ page: 3 });
    expect(stage.pressLetter('f')).toBe(false);
    expect(document.activeElement).toBe(stage.field());
    expect(stage.held()).toBe(t('book.find.onPages', { first: '4', last: '5' }));
    await searched(stage, 'gate');
    expect([
      stage.host.querySelector('.asi-book-find__results'),
      stage.host.querySelector('[role="listbox"]'),
      stage.field()?.getAttribute('aria-expanded'),
      stage.count(),
    ]).toEqual([null, null, 'false', t('book.find.count', { at: 1, total: 2 })]);

    // Arrow keys and clicking the field do nothing list-related while held.
    expect([stage.press('ArrowDown'), stage.press('ArrowUp')]).toEqual([false, false]);
    act(() => stage.field()?.click());
    expect([stage.host.querySelector('.asi-book-find__results'), stage.count()]).toEqual([null, t('book.find.count', { at: 1, total: 2 })]);

    // Enter and Shift+Enter step through the held pages' matches, marking each as current without opening a list.
    stage.press('Enter');
    const first = [stage.count(), stage.places.at(-1), stage.marks.at(-1)?.hit?.page, stage.host.querySelector('.asi-book-find__results')];
    stage.press('Enter');
    const second = [stage.count(), stage.places.at(-1), stage.marks.at(-1)?.hit?.page, stage.host.querySelector('.asi-book-find__results')];
    stage.press('Enter', true);
    const back = [stage.count(), stage.places.at(-1)?.page, stage.marks.at(-1)?.hit?.page];
    stage.press('Enter', true);
    const wrapped = [stage.count(), stage.places.at(-1)?.page, stage.marks.at(-1)?.hit?.page];
    expect({ first, second, back, wrapped }).toEqual({
      first: [t('book.find.count', { at: 1, total: 2 }), { page: 3, top: 100, ifHidden: true }, 3, null],
      second: [t('book.find.count', { at: 2, total: 2 }), { page: 4, top: 100, ifHidden: true }, 4, null],
      back: [t('book.find.count', { at: 1, total: 2 }), 3, 3],
      wrapped: [t('book.find.count', { at: 2, total: 2 }), 4, 4],
    });
  });

  it('names the page alone where one page is shown, with no results list', async () => {
    const stage = open({ page: 3, layout: 'single' });
    stage.pressLetter('f');
    expect(stage.held()).toBe(t('book.pageLabel', { page: '4' }));
    await searched(stage, 'gate');
    expect([stage.host.querySelector('.asi-book-find__results'), stage.count()]).toEqual([null, t('book.find.count', { at: 1, total: 1 })]);
    stage.press('Enter');
    expect([stage.host.querySelector('.asi-book-find__results'), stage.marks.at(-1)?.hit?.page]).toEqual([null, 3]);
  });

  it('steps only text matches on the held pages, without duplicating headings or offering page jumps', async () => {
    const book = findBook([['# Gate', 'The gate is shut.'], ['Another gate.']]);
    const stage = open({ page: 0, layout: 'single' }, book);
    stage.pressLetter('f');
    await searched(stage, 'gate');
    expect([stage.host.querySelector('.asi-book-find__results'), stage.count()]).toEqual([null, t('book.find.count', { at: 1, total: 2 })]);
    stage.press('Enter');
    const first = stage.marks.at(-1)?.hit;
    stage.press('Enter');
    const second = stage.marks.at(-1)?.hit;
    expect([first?.line, second?.line]).toEqual([0, 1]);
    stage.type('1');
    await stage.wait();
    expect([stage.host.querySelector('.asi-book-find__results'), stage.count()]).toEqual([null, null]);
  });

  it('searches the whole book and opens the list on a press of its name, and on Ctrl+F', async () => {
    const stage = open({ page: 3 });
    stage.pressLetter('f');
    await searched(stage, 'gate');
    stage.press('Enter');
    expect(stage.host.querySelector('.asi-book-find__results')).toBeNull();
    act(() => stage.host.querySelector<HTMLElement>('.asi-book-find__held')?.click());
    await stage.wait();
    expect([stage.held(), stage.host.querySelector('.asi-book-find__results') !== null, pagesListed(stage).length, document.activeElement === stage.field()]).toEqual([null, true, 3, true]);

    stage.pressLetter('f');
    await stage.wait();
    expect([stage.host.querySelector('.asi-book-find__results'), stage.count()]).toEqual([null, t('book.find.count', { at: 1, total: 2 })]);
    expect(stage.pressFind()).toBe(false);
    await stage.wait();
    expect([stage.held(), stage.host.querySelector('.asi-book-find__results') !== null, pagesListed(stage).length]).toEqual([null, true, 3]);
  });

  it('forgets the pages once closed: the search button opens the whole book with its list', async () => {
    const stage = open({ page: 3 });
    stage.pressLetter('f');
    await searched(stage, 'gate');
    stage.press('Escape');
    expect(stage.field()).toBeNull();
    act(() => stage.host.querySelector<HTMLElement>('.asi-book-find button')?.click());
    await stage.wait();
    expect([stage.held(), pagesListed(stage).length]).toEqual([null, 3]);
  });

  it('leaves an F typed into the field to the field', () => {
    const stage = open({ page: 3 });
    stage.pressFind();
    const event = new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true });
    act(() => void stage.field()?.dispatchEvent(event));
    expect([event.defaultPrevented, stage.held()]).toEqual([false, null]);
  });

  it('looks in no other book and shows no list while held, and the all-books switch opens the list for all books', async () => {
    shelves = await shelfStage([
      { title: 'This Book', pages: GATE, indexed: true },
      { title: 'Amber Roads', pages: [['A gate in the hills.']], indexed: true },
    ]);
    const book = findBook(GATE, { fields: { shelf: shelves.shelf, sha256: shaOf(0) } });
    shelves.live.set(shaOf(0), book.index);
    shelves.shelf.setAllBooks(true);
    const stage = open({ page: 3 }, book);
    stage.pressLetter('f');
    await searched(stage, 'gate');
    stage.press('Enter');
    const allBooks = (): HTMLElement | null => stage.host.querySelector<HTMLElement>(`[aria-label="${t('book.find.allBooks')}"], [aria-label="${t('book.find.thisBook')}"]`);
    expect([stage.host.querySelector('.asi-book-find__results'), allBooks()?.getAttribute('aria-pressed')]).toEqual([null, 'false']);

    act(() => allBooks()?.click());
    const { shelf } = shelves;
    await stage.until(() => shelf.getSnapshot().reading === 0 && stage.rows().some((row) => row[0] === 'book'));
    expect([stage.held(), pagesListed(stage).length, allBooks()?.getAttribute('aria-pressed'), shelf.allBooks()]).toEqual([null, 3, 'true', true]);
  });
});
