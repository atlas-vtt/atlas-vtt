// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import type { Highlight } from '../../src/read/readerTypes';
import { findBook, mountFind, type FindBook, type FindStage } from '../support/findStage';
import { notedHighlight } from '../support/shelfRecords';
import { shaOf, shelfStage, type ShelfStage, type StageBook } from '../support/shelfStage';

/** A book whose text holds the ferry and a title of it; its notes speak of silver, which its text never does. */
const PAGES = [['# The Ferry', 'The ferry crosses at dawn.'], ['Nothing of note.'], ['The ferryman waits.'], ['The far shore.']];
const NOTES: readonly Highlight[] = [
  notedHighlight('toll', 2, 'The ferryman wants **silver** coins, not copper.', { text: 'The ferryman waits.' }),
  notedHighlight('shore', 3, 'Bring rope.', { name: 'Silver shore', text: 'The far shore.' }),
  notedHighlight('dawn', 0, 'Cross before the ferry fills up.', { text: 'The ferry crosses at dawn.', top: 120 }),
];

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

function open(book: FindBook, options: Parameters<typeof mountFind>[1] = {}): FindStage {
  books.push(book);
  const stage = mountFind(book.session, { read: true, ...options });
  stages.push(stage);
  return stage;
}

async function search(stage: FindStage, query: string, opened: () => unknown = () => stage.pressFind()): Promise<void> {
  opened();
  stage.type(query);
  await stage.wait();
  await stage.until(() => stage.count() !== null);
}

describe('the notes on this book\'s highlights', () => {
  it('lists the notes that hold the search under "Your notes", after the titles and before the text, each with its words set apart, its highlight and its page', async () => {
    const stage = open(findBook(PAGES, { highlights: NOTES }));
    await search(stage, 'ferry');
    expect(stage.rows()).toEqual([
      ['section', 'Headings', '1'],
      ['heading', 'The Ferry', 'p. 1'],
      ['section', t('book.find.notes'), '2'],
      ['note', 'Cross before the [ferry] fills up.', 'The ferry crosses at dawn.', 'p. 1'],
      ['note', 'The [ferry]man wants silver coins, not copper.', 'The ferryman waits.', 'p. 3'],
      ['section', 'Text', '3'],
      ['page', 'Page 1', '2'], ['text', 'Ferry'], ['text', 'ferry'],
      ['page', 'Page 3', '1'], ['text', 'ferry'],
    ]);
    expect(stage.count()).toBe(t('book.find.count', { at: 1, total: 6 }));
  });

  it('finds a word that only the notes and a highlight\'s name hold, and turns to the highlight with its note open on a press and on Enter', async () => {
    const stage = open(findBook(PAGES, { highlights: NOTES }));
    await search(stage, 'silver');
    // What leads up to a word found gives way at its start, as a line of the text does, so the word is in view.
    expect(stage.rows()).toEqual([
      ['section', t('book.find.notes'), '2'],
      ['note', '…ferryman wants [silver] coins, not copper.', 'The ferryman waits.', 'p. 3'],
      ['note', '[Silver] shore', 'The far shore.', 'p. 4'],
    ]);
    act(() => [...stage.host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-kind="note"]')][1]?.click());
    expect(stage.places).toEqual([{ page: 3, top: 100, focus: { type: 'open', id: 'shore', page: 3 } }]);
    stage.press('ArrowDown');
    stage.press('Enter');
    expect(stage.places.at(-1)).toEqual({ page: 2, top: 100, focus: { type: 'open', id: 'toll', page: 2 } });
    // A note gone to sets no text match apart: the query's matches stand on the pages as typed, none current.
    expect(stage.marks.filter((mark) => mark !== null && (mark.hit !== null || mark.since !== null))).toEqual([]);
  });

  it('finds a note as it is typed, while the search stands', async () => {
    const book = findBook(PAGES, { highlights: NOTES });
    const stage = open(book);
    await search(stage, 'lantern');
    act(() => book.session.reader.edit({ type: 'noteHighlight', id: 'dawn', note: 'A lantern hangs at the bow.' }));
    expect(stage.rows()).toEqual([['section', t('book.find.notes'), '1'], ['note', 'A [lantern] hangs at the bow.', 'The ferry crosses at dawn.', 'p. 1']]);
  });

  it('held to the pages in view (F), opens no list and skips note hits, then shows all of them once the whole book is asked for', async () => {
    const stage = open(findBook(PAGES, { highlights: NOTES }), { page: 1 });
    stage.pressLetter('f');
    stage.type('silver');
    await stage.wait();
    const pages = (): string[] => stage.rows().filter((row) => row[0] === 'note').map((row) => row[3] ?? '');
    expect([stage.held(), stage.host.querySelector('.asi-book-find__results'), stage.count(), pages()]).toEqual([t('book.find.onPages', { first: '2', last: '3' }), null, null, []]);
    stage.press('Enter');
    expect(stage.places).toEqual([]);
    act(() => stage.host.querySelector<HTMLElement>('.asi-book-find__held')?.click());
    expect([stage.held(), stage.host.querySelector('.asi-book-find__results') !== null, pages()]).toEqual([null, true, ['p. 3', 'p. 4']]);
  });

  it('held to the pages in view (F), steps only text matches even where a highlight note on those pages also holds the word', async () => {
    const stage = open(findBook(PAGES, { highlights: NOTES }), { page: 1 });
    await search(stage, 'ferry', () => stage.pressLetter('f'));
    expect([stage.host.querySelector('.asi-book-find__results'), stage.count()]).toEqual([null, t('book.find.count', { at: 1, total: 1 })]);
    stage.press('Enter');
    expect([stage.places.at(-1), stage.marks.at(-1)?.hit?.page]).toEqual([{ page: 2, top: 100, ifHidden: true }, 2]);
  });
});

describe('the notes on the other books\' highlights', () => {
  const LIBRARY: StageBook[] = [
    { title: 'This Book', pages: PAGES, indexed: true },
    { title: 'Amber Roads', pages: [['A silver road runs east.'], ['Nothing here.']], indexed: true, highlights: [notedHighlight('east', 1, 'Silver is mined here.', { text: 'Nothing here.' })] },
    { title: 'Barrow Law', pages: [['Barrows and bones.']], indexed: true, highlights: [notedHighlight('law', 0, 'The warden pays in silver.', { name: 'Toll', text: 'Barrows and bones.' })] },
    { title: 'Cinder Court', pages: [['Ash only.']], indexed: true, highlights: [notedHighlight('ash', 0, 'Copper here.')] },
  ];

  async function searchingAll(query: string): Promise<{ stage: FindStage; stand: ShelfStage }> {
    const stand = await shelfStage(LIBRARY);
    shelves = stand;
    const book = findBook(PAGES, { highlights: NOTES, fields: { shelf: stand.shelf, sha256: shaOf(0) } });
    stand.live.set(shaOf(0), book.index);
    const stage = open(book);
    stage.pressFind();
    stage.type(query);
    act(() => stage.host.querySelector<HTMLElement>(`[aria-label="${t('book.find.allBooks')}"]`)?.click());
    await stage.wait();
    await stage.until(() => stage.rows().filter((row) => row[0] === 'book').length === 2);
    await stage.wait(150);
    return { stage, stand };
  }

  it('lists each other book with its notes first, a book whose notes alone hold the search too, without opening a PDF', async () => {
    const { stage, stand } = await searchingAll('silver');
    expect(stage.rows().slice(3)).toEqual([
      ['section', 'Other books', '2'],
      ['book', 'Amber Roads', '2'],
      ['note', '[Silver] is mined here.', 'Nothing here.', 'p. 2'],
      ['text', 'silver'],
      ['book', 'Barrow Law', '1'],
      ['note', '…warden pays in [silver].', 'Toll', 'p. 1'],
    ]);
    expect([stand.opened, [...stand.records.reads].sort()]).toEqual([[], [shaOf(1), shaOf(2), shaOf(3)]]);
  });

  it('reads each book\'s record once as keys are typed, and finds a note written since without reading it again', async () => {
    const { stage, stand } = await searchingAll('silver');
    stage.type('silv');
    await stage.wait();
    stage.type('copper');
    await stage.until(() => stage.rows().some((row) => row[1] === 'Cinder Court'));
    act(() => stand.records.write(shaOf(1), [notedHighlight('east', 1, 'Copper, not silver.', { text: 'Nothing here.' })]));
    await stage.until(() => stage.rows().some((row) => row[1] === 'Amber Roads'));
    expect([stage.rows().filter((row) => row[0] === 'book' || row[0] === 'note').map((row) => row[1]), stand.records.reads.length]).toEqual([
      ['…coins, not [copper].', 'Amber Roads', '[Copper], not silver.', 'Cinder Court', '[Copper] here.'], 3,
    ]);
  });

  it('opens the other book at a press on its note and hands its search the note, which opens there with the highlight', async () => {
    const { stage, stand } = await searchingAll('silver');
    act(() => [...stage.host.querySelectorAll<HTMLElement>('.asi-book-find__hit[data-in-book][data-kind="note"]')][1]?.click());
    expect(stand.shown).toEqual([shaOf(2)]);
    const there = open(findBook(LIBRARY[2]?.pages ?? [], { highlights: LIBRARY[2]?.highlights ?? [], fields: { shelf: stand.shelf, sha256: shaOf(2) } }));
    await there.until(() => there.places.length > 0);
    expect([there.field()?.value, there.places, there.current()]).toEqual(['silver', [{ page: 0, top: 100, focus: { type: 'open', id: 'law', page: 0 } }], null]);
    there.press('ArrowDown');
    expect(there.current()).toContain('warden pays in silver.');
  });
});
