// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { PageTexts } from '../../src/read/pageTexts';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { statblockNames } from '../../src/scanJob/scanJobTypes';
import type { BookSession } from '../../src/book/BookSession';
import { bookPdf, statblock } from '../scanJob/scanFixtures';
import { findBook, mountFind, type FindStage } from '../support/findStage';
import { sessionStandIn } from '../support/sessionStandIn';

const PAGES = 20;
const NAMES = statblockNames([statblock(3, { name: 'Giant Owl' }), statblock(12, { name: 'Cave Bat' })]);

/** A book of twenty pages with two statblocks, whose pages' text never comes. */
function extracted(): BookSession {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', PAGES), [statblock(3, { name: 'Giant Owl' }), statblock(12, { name: 'Cave Bat' })], { templateId: null, createMode: 'new', folder: 'Book' });
  return sessionStandIn({ document: { info: { pageCount: PAGES } }, texts: new PageTexts(() => new Promise<never>(() => undefined)) }, { state: { draft } }).session;
}

/** Five pages: the gate stands on the second and the fourth. */
const GATE = ['Nothing here', 'Open the old gate at night', 'Nothing here', 'The gate is shut', 'Nothing here'].map((line) => [line]);

let stage: FindStage | null = null;

afterEach(() => {
  stage?.unmount();
  stage = null;
  document.body.replaceChildren();
});

describe('the book\'s search', () => {
  it('opens on Ctrl+F with the field focused, lists a statblock by part of its name, and turns to its page on Enter', () => {
    stage = mountFind(extracted(), { statblocks: NAMES });
    expect(stage.field()).toBeNull();
    expect(stage.pressFind()).toBe(false);
    const input = stage.field();
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    stage.type('BAT');
    expect(stage.rows()).toEqual([['section', 'Statblocks', '1'], ['statblock', 'Cave Bat', 'p. 13']]);
    stage.press('Enter');
    expect(stage.viewer()).toEqual({ page: '12', shown: 'statblock-12' });
    expect([stage.field(), stage.host.querySelector('[role="listbox"]')]).toEqual([input, null]);
  });

  it('takes the first Escape after a result was gone to for itself, closing, so only a second Escape reaches the book\'s panel', () => {
    stage = mountFind(extracted(), { statblocks: NAMES });
    stage.pressFind();
    stage.type('BAT');
    stage.press('Enter');
    expect([stage.press('Escape'), stage.field()]).toEqual([true, null]);
    expect(stage.press('Escape')).toBe(false);
  });

  it('closes on an Escape the book\'s panel hears while the focus is elsewhere in the book, and keeps it from the panel', () => {
    stage = mountFind(extracted(), { statblocks: NAMES });
    stage.pressFind();
    expect([stage.panelEscape(), stage.field()]).toEqual([false, null]);
    expect(stage.panelEscape()).toBeUndefined();
  });

  it('offers the page a number names, walks its results with the arrow keys around both ends, and closes on Escape', () => {
    stage = mountFind(extracted(), { statblocks: NAMES });
    stage.pressFind();
    stage.type('4');
    expect(stage.rows()).toEqual([['page', 'Go to page 4']]);
    stage.type('a');
    expect(stage.current()).toBe('Giant Owlp. 4');
    stage.press('ArrowDown');
    expect(stage.current()).toBe('Cave Batp. 13');
    stage.press('ArrowDown');
    expect(stage.current()).toBe('Giant Owlp. 4');
    stage.press('ArrowUp');
    expect(stage.current()).toBe('Cave Batp. 13');
    stage.press('Escape');
    expect(stage.field()).toBeNull();
    expect(stage.viewer().page).toBe('0');
  });

  it('keeps its query for the next time it is opened, and starts again at the first result', () => {
    stage = mountFind(extracted(), { statblocks: NAMES });
    stage.pressFind();
    stage.type('a');
    stage.press('ArrowDown');
    stage.press('Enter');
    expect([stage.viewer().page, stage.count()]).toEqual(['12', '2 of 2']);
    stage.press('Escape');
    stage.pressFind();
    expect([stage.field()?.value, stage.count(), stage.current()]).toEqual(['a', '1 of 2', 'Giant Owlp. 4']);
    stage.press('Enter');
    expect(stage.viewer().page).toBe('3');
  });

  it('goes to the first result on an Enter pressed before the pages\' text has given any, as it comes', async () => {
    const book = findBook(GATE);
    stage = mountFind(book.session, { read: true });
    stage.pressFind();
    stage.type('gate');
    stage.press('Enter');
    expect(stage.places).toEqual([]);
    await stage.wait(400);
    await stage.until(() => stage?.places.length === 1);
    expect([stage.places.map((place) => place.page), stage.marks.at(-1)?.hit?.page]).toEqual([[1], 1]);
    book.index.dispose();
  });

  it('puts its list away for a press elsewhere and stands, with its marks, while something is searched; closes while nothing is', async () => {
    const book = findBook(GATE);
    stage = mountFind(book.session, { read: true });
    const elsewhere = (): void => void stage?.host.querySelector('.elsewhere')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    stage.pressFind();
    stage.type('gate');
    await stage.wait();
    await stage.until(() => stage?.count() === '1 of 2');
    stage.press('Enter');
    stage.press('ArrowDown');
    expect(stage.host.querySelector('[role="listbox"]')).not.toBeNull();
    elsewhere();
    await stage.wait(0);
    expect([stage.host.querySelector('[role="listbox"]'), stage.field()?.value, stage.marks.at(-1)?.query, stage.count()]).toEqual([null, 'gate', 'gate', '1 of 2']);
    stage.type('');
    elsewhere();
    await stage.wait(0);
    expect([stage.field(), stage.marks.at(-1)]).toEqual([null, null]);
    book.index.dispose();
  });
});
