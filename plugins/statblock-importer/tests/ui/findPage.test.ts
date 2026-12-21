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
  it('opens the field focused and named for the spread in view, listing only what stands on its pages', async () => {
    const stage = open({ page: 3 });
    expect(stage.pressLetter('f')).toBe(false);
    expect(document.activeElement).toBe(stage.field());
    expect(stage.held()).toBe(t('book.find.onPages', { first: '4', last: '5' }));
    await searched(stage, 'gate');
    expect([pagesListed(stage), stage.count()]).toEqual([[t('book.pageLabel', { page: '4' }), t('book.pageLabel', { page: '5' })], t('book.find.count', { at: 1, total: 2 })]);
  });

  it('names the page alone where one page is shown', async () => {
    const stage = open({ page: 3, layout: 'single' });
    stage.pressLetter('f');
    expect(stage.held()).toBe(t('book.pageLabel', { page: '4' }));
    await searched(stage, 'gate');
    expect([pagesListed(stage), stage.count()]).toEqual([[t('book.pageLabel', { page: '4' })], t('book.find.count', { at: 1, total: 1 })]);
  });

  it('searches the whole book on a press of its name, and on Ctrl+F, as before', async () => {
    const stage = open({ page: 3 });
    stage.pressLetter('f');
    await searched(stage, 'gate');
    act(() => stage.host.querySelector<HTMLElement>('.asi-book-find__held')?.click());
    await stage.wait();
    expect([stage.held(), pagesListed(stage).length, document.activeElement === stage.field()]).toEqual([null, 3, true]);

    stage.pressLetter('f');
    await stage.wait();
    expect(pagesListed(stage).length).toBe(2);
    expect(stage.pressFind()).toBe(false);
    await stage.wait();
    expect([stage.held(), pagesListed(stage).length]).toEqual([null, 3]);
  });

  it('forgets the pages once closed: the search button opens the whole book', async () => {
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

  it('looks in no other book while held, and the all-books switch lets go of the pages', async () => {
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
    const allBooks = (): HTMLElement | null => stage.host.querySelector<HTMLElement>(`[aria-label="${t('book.find.allBooks')}"], [aria-label="${t('book.find.thisBook')}"]`);
    expect([stage.rows().some((row) => row[0] === 'book'), allBooks()?.getAttribute('aria-pressed')]).toEqual([false, 'false']);

    act(() => allBooks()?.click());
    const { shelf } = shelves;
    await stage.until(() => shelf.getSnapshot().reading === 0 && stage.rows().some((row) => row[0] === 'book'));
    expect([stage.held(), pagesListed(stage).length, allBooks()?.getAttribute('aria-pressed'), shelf.allBooks()]).toEqual([null, 3, 'true', true]);
  });
});
