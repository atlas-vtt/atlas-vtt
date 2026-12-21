// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { findBook, mountFind, type FindBook, type FindStage } from '../support/findStage';

/** Six pages: the gate stands on the second, the fourth and the fifth. */
const GATE = ['Nothing here', 'Open the old gate at night', 'Nothing here', 'The gate is shut', 'A gate of iron', 'Nothing here'].map((line) => [line]);

const stages: FindStage[] = [];
const books: FindBook[] = [];

afterEach(() => {
  for (const stage of stages.splice(0)) stage.unmount();
  for (const book of books.splice(0)) book.index.dispose();
  document.body.replaceChildren();
});

function open(options: Parameters<typeof mountFind>[1] = {}): FindStage {
  const book = findBook(GATE);
  books.push(book);
  const stage = mountFind(book.session, { read: true, ...options });
  stages.push(stage);
  return stage;
}

/** What the pages are told to mark now: its query, whether one match is set apart, and whether it fades. */
function marked(stage: FindStage): { readonly query: string; readonly current: boolean; readonly fades: boolean } | null {
  const mark = stage.marks.at(-1) ?? null;
  return mark && { query: mark.query, current: mark.hit !== null, fades: mark.since !== null };
}

describe('the search\'s marks while a query is typed', () => {
  it('marks every match as the typing pauses, none set apart and nothing turned to, until Enter goes to one', async () => {
    const stage = open({ page: 2 });
    stage.pressFind();
    stage.type('gate');
    await stage.wait(200);
    expect([marked(stage), stage.places]).toEqual([{ query: 'gate', current: false, fades: false }, []]);
    await stage.until(() => stage.count() !== null);
    stage.press('Enter');
    expect([marked(stage), stage.places.map((place) => place.page)]).toEqual([{ query: 'gate', current: true, fades: true }, [1]]);
  });

  it('marks the pages F holds the search to as it is typed, with no results list, and steps them on Enter and Shift+Enter', async () => {
    const stage = open({ page: 3 });
    stage.pressLetter('f');
    stage.type('gate');
    await stage.wait(200);
    expect([stage.held() !== null, stage.host.querySelector('.asi-book-find__results'), marked(stage), stage.places]).toEqual([true, null, { query: 'gate', current: false, fades: false }, []]);
    await stage.until(() => stage.count() !== null);
    stage.press('Enter');
    expect([stage.host.querySelector('.asi-book-find__results'), marked(stage), stage.marks.at(-1)?.hit?.page, stage.count()]).toEqual([null, { query: 'gate', current: true, fades: true }, 3, '1 of 2']);
    stage.press('Enter');
    expect([stage.host.querySelector('.asi-book-find__results'), stage.marks.at(-1)?.hit?.page, stage.count()]).toEqual([null, 4, '2 of 2']);
    stage.press('Enter', true);
    expect([stage.host.querySelector('.asi-book-find__results'), stage.marks.at(-1)?.hit?.page, stage.count()]).toEqual([null, 3, '1 of 2']);
  });

  it('follows the query as it narrows or widens, and takes the marks away as the field is emptied or the search closes', async () => {
    const stage = open();
    stage.pressFind();
    stage.type('ga');
    await stage.wait(200);
    const first = marked(stage)?.query;
    stage.type('gate');
    await stage.wait(200);
    const narrowed = marked(stage)?.query;
    stage.type('');
    const emptied = marked(stage);
    stage.type('gat');
    await stage.wait(200);
    const again = marked(stage)?.query;
    stage.press('Escape');
    expect({ first, narrowed, emptied, again, closed: marked(stage) }).toEqual({ first: 'ga', narrowed: 'gate', emptied: null, again: 'gat', closed: null });
  });

  it('marks nothing for a query shorter than the pages\' text is searched for', async () => {
    const stage = open();
    stage.pressFind();
    stage.type('g');
    await stage.wait(200);
    expect(marked(stage)).toBeNull();
  });

  it('marks again, none set apart, as a query is typed after a result was gone to', async () => {
    const stage = open();
    stage.pressFind();
    stage.type('gate');
    await stage.wait();
    await stage.until(() => stage.count() !== null);
    stage.press('Enter');
    stage.type('gat');
    await stage.wait(200);
    expect(marked(stage)).toEqual({ query: 'gat', current: false, fades: false });
  });
});
