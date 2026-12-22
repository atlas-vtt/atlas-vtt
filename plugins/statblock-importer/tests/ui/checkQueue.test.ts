// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { TeachView } from '../../src/extract/extractionState';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import type { TeachState } from '../../src/teach/teachMachine';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import { usePageCount } from '../../src/ui/panel/PanelContext';
import { shownPages } from '../../src/ui/read/pageView';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { askedItem, checkItems, checks, emptyItems, nextToCheckPlace } from '../../src/ui/scan/book/checkQueue';
import type { ReadingPlace } from '../../src/scanJob/book/nextStatblock';
import type { StatblockFields } from '../../src/scanJob/scanJobTypes';
import { useBookView } from '../../src/ui/scan/book/BookContext';
import { TeachOverlay } from '../../src/ui/scan/book/TeachOverlay';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { FieldEditor } from '../../src/ui/scan/book/FieldEditor';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const SETTINGS = { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings };
const SIZE = { width: 612, height: 792 };
const OGRE = { parts: [{ page: 4, rect: [36, 72, 300, 400] as const }] };

/**
 * Three statblocks of one kind: Aboleth's hit points do not fit their field, Goblin's name was read unsure, Ogre's
 * speed was not read; Aboleth and Ogre each hold a line no field took.
 */
function book(): BookDraft {
  const { speed: _speed, ...ogre } = fiveE(4, 'Ogre').fields;
  const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [
    fiveE(1, 'Aboleth', { hp: '7d8 (31)' }, ['field-misfit:hp', 'stray:Temper Sullen']),
    fiveE(2, 'Goblin', {}, ['field-check:name']),
    { ...fiveE(4, 'Ogre', {}, ['stray:Song Hums low']), fields: ogre },
  ], CHOICE);
  return { ...draft, statblocks: draft.statblocks.map((statblock) => ({ ...statblock, kind: 'creature' })) };
}

function teach(state: Partial<TeachState>): { teach: TeachView } {
  return { teach: { state: { phase: { kind: 'settled' }, step: 1, found: 3, toCheck: 3, fixes: [], ...state }, drawing: null, fixes: [], result: null } };
}

/** The learner asks about Ogre's speed, which nothing read; it counts three fields of the kind as unsure. */
const ASKING_OGRE = teach({ phase: { kind: 'asking', question: { kind: 'value', statblock: OGRE, key: 'speed', why: 'empty', certainty: 0 } } });

/** The bar, and over each page in view what teaching draws there, as the book view lays them out. */
function Book(): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  useTeaching(viewer, dispatch);
  const pages = shownPages(viewer, pageCount).map((page) => React.createElement(TeachOverlay, { key: page, page, size: SIZE }));
  return React.createElement(React.Fragment, null, React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), ...pages);
}

function open(asking = ASKING_OGRE, page = 1, draft = book(), beside: React.ReactElement | null = null): { harness: BookHarness; fix: ReturnType<typeof vi.fn> } {
  const fix = vi.fn(async (_fix: FieldFix) => undefined);
  const teacher = { fix, fixAll: vi.fn(async () => undefined), unfix: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), seen: vi.fn() };
  const harness = renderInBook(React.createElement(React.Fragment, null, React.createElement(Book), beside), draft, null, { template: bookTemplate(draft), ...asking }, page, SETTINGS, { teacher, teaches: true });
  unloadAfterTest(() => harness.unmount());
  return { harness, fix };
}

const buttonNamed = (harness: BookHarness, text: string): HTMLButtonElement | undefined => [...harness.host.querySelectorAll('button')].find((each) => each.textContent === text);
const said = (harness: BookHarness): string | null => harness.host.querySelector('.asi-book-bar__teach')?.textContent ?? null;
const card = (harness: BookHarness): string | null => harness.host.querySelector('.asi-value-card__field')?.textContent ?? null;
const where = (harness: BookHarness): [number, string | null] => [harness.viewer().page, harness.viewer().shown];

describe('the question whether a box is a statblock', () => {
  it('stands alone in the view until it is answered: no value\'s card shows on the other page of its spread, where the statblock the strip shows is in doubt', () => {
    // Aboleth's hit points are in doubt on page 1; teaching asks about a box on page 2, the same spread.
    const box = { kind: 'statblock', candidate: { parts: [{ page: 2, rect: [320, 420, 580, 700] }], certainty: 0.5 } } as const;
    const { harness } = open(teach({ phase: { kind: 'asking', question: box } }));
    const cards = (): (string | null)[] => [...harness.host.querySelectorAll('.asi-teach-card')].map((each) => each.querySelector('.asi-value-card__field, .asi-teach-card__question')?.textContent ?? null);
    expect([harness.viewer().page, harness.viewer().shown, cards()]).toEqual([2, null, ['Is this a statblock?']]);
    harness.set(teach({}));
    expect(cards()).toEqual(['HP']);
  });
});

describe('the question whether a box is a statblock, while it is open', () => {
  it('is where Next to check turns first, before any value in doubt nearer the user, and its card shows there, the view turned to it', () => {
    // Teaching asks whether Ogre's box on page 4 is a statblock; Aboleth on page 1 and Goblin on page 2 are in doubt.
    const { harness } = open(teach({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: { ...OGRE, certainty: 0.5 } } }, step: 0 }));
    harness.click(buttonNamed(harness, 'Next to check'));
    expect([where(harness), harness.viewer().turn, harness.host.querySelector('.asi-teach-card__question')?.textContent]).toEqual([[4, 'statblock-4'], 4, 'Is this a statblock?']);
    harness.click(buttonNamed(harness, 'Next to check'));
    expect(where(harness)).toEqual([4, 'statblock-4']);
  });
});

describe('a value the user armed', () => {
  it('lets go of its arming and its card once Next to check turns to another statblock on the same spread, whose card shows and whose answers are its own', () => {
    const draft = book();
    const aboleth = draft.statblocks[0];
    if (!aboleth) throw new Error('no statblock');
    // Aboleth's CR in the sheet, with its Point on page.
    const cr = React.createElement(FieldEditor, { statblock: aboleth, listed: { key: 'cr', label: 'CR', field: { key: 'cr', label: 'CR', type: 'rating' } } });
    const { harness, fix } = open(ASKING_OGRE, 1, draft, cr);
    harness.click(harness.host.querySelector('.asi-book-field__point'));
    expect([harness.viewer().tool.kind, card(harness)]).toEqual(['point', 'CR']);
    harness.click(buttonNamed(harness, 'Next to check'));
    expect([where(harness), harness.viewer().tool.kind, card(harness)]).toEqual([[2, 'statblock-2'], 'browse', 'Name']);
    harness.click(buttonNamed(harness, 'Empty'));
    expect((fix.mock.calls.at(-1)?.[0] as FieldFix | undefined)?.statblock.parts[0]?.page).toBe(2);
  });
});

describe('what is left to check', () => {
  it('counts every value teaching holds empty, not only the one it asks about now', () => {
    const read = book();
    // Goblin's senses were not read either.
    const unread = ({ senses: _senses, ...fields }: StatblockFields): StatblockFields => fields;
    const draft = { ...read, statblocks: read.statblocks.map((statblock) => (statblock.id === 'statblock-2' ? { ...statblock, fields: unread(statblock.fields) } : statblock)) };
    const goblin = { parts: [{ page: 2, rect: [36, 72, 300, 400] as const }] };
    const unsure = [
      { statblock: OGRE, key: 'speed', why: 'empty' as const, certainty: 0 },
      { statblock: goblin, key: 'senses', why: 'empty' as const, certainty: 0 },
      { statblock: goblin, key: 'name', why: 'doubt' as const, certainty: 0.4 },
    ];
    const state = { ...ASKING_OGRE.teach.state, unsure };
    const empty = emptyItems(draft, state);
    expect(empty).toEqual([{ statblockId: 'statblock-4', key: 'speed' }, { statblockId: 'statblock-2', key: 'senses' }]);
    const asked = askedItem(draft, state);
    expect(checkItems(draft, asked).map((item) => item.key).sort()).toEqual(['hp', 'name', 'speed']);
    expect(checkItems(draft, asked, empty).map((item) => item.key).sort()).toEqual(['hp', 'name', 'senses', 'speed']);
  });
});

/** Five statblocks, one a page from page 1, each but the second with its name in doubt; nothing was read of the second's speed. */
function fiveInDoubt(): BookDraft {
  const { speed: _speed, ...unread } = fiveE(2, 'Wisp 2').fields;
  const wisps = [1, 2, 3, 4, 5].map((page) => (page === 2 ? { ...fiveE(page, 'Wisp 2'), fields: unread } : fiveE(page, `Wisp ${page}`, {}, ['field-check:name'])));
  return draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), wisps, CHOICE);
}

const asking = (page: number, key: string, why: 'empty' | 'doubt' = 'empty'): TeachState => teach({ phase: { kind: 'asking', question: { kind: 'value', statblock: { parts: [{ page, rect: [36, 72, 300, 400] }] }, key, why, certainty: 0 } } }).teach.state;

/** Where Next to check turns `presses` times from `at`, nothing answered, after a fix that changed the statblocks `unseen`. */
function walk(draft: BookDraft, state: TeachState, presses: number, at: ReadingPlace = { page: 0, layout: 'single', firstPagePaired: false, shown: null }, unseen: readonly string[] = []): (string | undefined)[] {
  const queue = { unseen, ...checks(draft, state, () => []) };
  const visited: (string | undefined)[] = [];
  let place: ReadingPlace = at;
  for (let press = 0; press < presses; press++) {
    const next = nextToCheckPlace(draft, place, queue);
    visited.push(next?.statblockId);
    if (next) place = { page: next.page, layout: 'single', firstPagePaired: false, shown: next.statblockId };
  }
  return visited;
}

describe('Next to check', () => {
  it('goes forward through every statblock left, the one teaching asks about at its place, though the question is not answered', () => {
    const draft = fiveInDoubt();
    expect(walk(draft, asking(2, 'speed'), 5)).toEqual(['statblock-1', 'statblock-2', 'statblock-3', 'statblock-4', 'statblock-5']);
    expect(walk(draft, asking(2, 'speed'), 5, { page: 2, layout: 'single', firstPagePaired: false, shown: null })).toEqual(['statblock-3', 'statblock-4', 'statblock-5', 'statblock-1', 'statblock-2']);
  });

  it('neither counts nor turns to a statblock that is not ticked, though teaching asks about it or a fix changed it', () => {
    const draft = fiveInDoubt();
    const unticked = { ...draft, statblocks: draft.statblocks.map((statblock) => (statblock.id === 'statblock-2' ? { ...statblock, included: false } : statblock)) };
    const state = asking(2, 'speed');
    expect(checks(unticked, state, () => []).items.map((item) => item.statblockId)).toEqual(['statblock-1', 'statblock-3', 'statblock-4', 'statblock-5']);
    expect(walk(unticked, state, 4)).toEqual(['statblock-1', 'statblock-3', 'statblock-4', 'statblock-5']);
    expect(walk(unticked, state, 1, undefined, ['statblock-2'])).toEqual(['statblock-1']);
  });
});

describe('what is left to check on a book the scan reader read', () => {
  it('asks nothing about a value the statblock shown holds, and counts a doubt about a value once, however its key is spelt', () => {
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['CHA:doubtful', 'hp-unchecked'])], CHOICE);
    const frame = { parts: [{ page: 1, rect: [36, 72, 300, 400] as const }] };
    const unsure = ['stats', 'hit_dice', 'ac'].map((key) => ({ statblock: frame, key, why: 'empty' as const, certainty: 0 }));
    const state = { ...asking(1, 'ac'), unsure };
    expect([askedItem(draft, state), emptyItems(draft, state)]).toEqual([null, []]);
    const asked = askedItem(draft, asking(1, 'stats', 'doubt'));
    expect(checkItems(draft, asked).map((item) => item.key)).toEqual(['stats.5', 'hp']);
  });
});

describe('checking a taught book', () => {
  it('counts each value it will ask about, asks about the statblock shown, and comes to All checked by answering', () => {
    const { harness, fix } = open();
    // Aboleth's hit points, Goblin's name and Ogre's speed; the lines no field took are no question.
    expect(said(harness)).toBe('3 to check');
    // The view stays where the user is, and the card asks about the statblock the strip shows there.
    expect(where(harness)[0]).toBe(1);
    expect(card(harness)).toBe('HP');

    // Next to check goes forward from where the user is: to Goblin, then to Ogre, whose speed teaching asks about.
    harness.click(buttonNamed(harness, 'Next to check'));
    expect([where(harness), card(harness)]).toEqual([[2, 'statblock-2'], 'Name']);
    harness.click(buttonNamed(harness, 'Next to check'));
    expect(where(harness)).toEqual([4, 'statblock-4']);
    // Right answers for this statblock alone: the card speaks of no other.
    expect(card(harness)).toBe('Speed');
    harness.click(buttonNamed(harness, 'Right'));
    expect((fix.mock.calls.at(-1)?.[0] as FieldFix | undefined)?.value).toEqual({ kind: 'right' });
    harness.set(teach({ toCheck: 2 }));
    expect([said(harness), where(harness)]).toEqual(['2 to check', [4, 'statblock-4']]);

    // Ogre holds only a line no field took: Next to check goes round to Aboleth.
    harness.click(buttonNamed(harness, 'Next to check'));
    expect([where(harness), card(harness)]).toEqual([[1, 'statblock-1'], 'HP']);
    harness.click(buttonNamed(harness, 'Right'));
    expect(said(harness)).toBe('1 to check');

    harness.click(buttonNamed(harness, 'Next to check'));
    expect([where(harness), card(harness)]).toEqual([[2, 'statblock-2'], 'Name']);
    harness.click(buttonNamed(harness, 'Right'));
    expect(said(harness)).toBe('All checked');
    expect(buttonNamed(harness, 'Next to check')?.disabled).toBe(true);
  });

  it('neither counts nor turns to a value the statblock\'s template has no field for, and asks about a real doubt of that statblock instead', () => {
    // Goblin is in doubt only about a morale, Ogre about its hit points and a morale; teaching asks about Ogre's morale.
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [
      fiveE(1, 'Aboleth', { hp: '7d8 (31)' }, ['field-misfit:hp']),
      fiveE(2, 'Goblin', {}, ['field-check:morale']),
      fiveE(4, 'Ogre', {}, ['field-check:hp', 'field-check:morale']),
    ], CHOICE);
    const { harness } = open(teach({ phase: { kind: 'asking', question: { kind: 'value', statblock: OGRE, key: 'morale', why: 'doubt', certainty: 0 } } }), 1, draft);
    expect([said(harness), card(harness)]).toEqual(['2 to check', 'HP']);
    harness.click(buttonNamed(harness, 'Next to check'));
    expect([where(harness), card(harness)]).toEqual([[4, 'statblock-4'], 'HP']);
    harness.click(buttonNamed(harness, 'Next to check'));
    expect([where(harness), card(harness)]).toEqual([[1, 'statblock-1'], 'HP']);
  });
});
