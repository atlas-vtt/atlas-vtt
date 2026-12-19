// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { TeachState } from '../../src/teach/teachMachine';
import type { TeachView } from '../../src/extract/extractionState';
import type { Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { useBookView } from '../../src/ui/scan/book/BookContext';
import { TeachOverlay } from '../../src/ui/scan/book/TeachOverlay';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: null, createMode: 'with', folder: 'Deep Dwellers' } as const;
const SETTINGS = { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings };
const ASKED: Candidate = { parts: [{ page: 4, rect: [36, 72, 300, 400] }, { page: 5, rect: [36, 72, 300, 200] }], certainty: 0.6 };
const SIZE = { width: 612, height: 792 };

function book(): ReturnType<typeof draftOf> {
  return draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(4, 'Ogre')], CHOICE);
}

function teacher(): { answer: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> } {
  return { answer: vi.fn(async () => undefined), resume: vi.fn(async () => undefined) };
}

const teachState = (state: Partial<TeachState>): { teach: TeachView } => ({ teach: { state: { phase: { kind: 'idle' }, step: 0, found: null, toCheck: null, fixes: [], ...state }, drawing: null, fixes: [], result: null } });
const buttonNamed = (harness: BookHarness, text: string): HTMLButtonElement | undefined => [...harness.host.querySelectorAll('button')].find((button) => button.textContent?.includes(text));

let harness: BookHarness | null = null;
afterEach(() => harness?.unmount());

describe('teaching a book with text in its bar', () => {
  it('boxes one statblock after another on a book with text, and one missed statblock on a book of scanned pages', () => {
    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), book(), null, {}, 0, SETTINGS, { teacher: teacher(), teaches: true });
    harness.click(buttonNamed(harness, 'Add statblock'));
    expect(harness.viewer().tool).toEqual({ kind: 'box', for: 'teach', drag: null });
    harness.unmount();
    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), book(), null, {}, 0, SETTINGS);
    harness.click(buttonNamed(harness, 'Add statblock'));
    expect(harness.viewer().tool).toEqual({ kind: 'box', for: 'add', drag: null });
  });

  it('says how many questions the reading left before a step, that the book is read again before the first ends, then how many questions are left to check, or that all are', () => {
    const doubted = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['field-check:name']), fiveE(4, 'Ogre')], CHOICE);
    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), doubted, null, teachState({}), 0, SETTINGS, { teacher: teacher(), teaches: true });
    const said = (): string | null => harness?.host.querySelector('.asi-book-bar__teach')?.textContent ?? null;
    expect(said()).toBe('1 to check');
    harness.unmount();
    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), book(), null, teachState({}), 0, SETTINGS, { teacher: teacher(), teaches: true });
    expect(said()).toBe('All checked');
    harness.set(teachState({ phase: { kind: 'reading' }, step: 1 }));
    expect(said()).toBe('Reading again…');
    // Whether Ogre's box is a statblock is the one question left; the fields of a kind the reading is unsure of count by the values asked about.
    harness.set(teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 12, toCheck: 7 }));
    expect(said()).toBe('1 to check');
    harness.set(teachState({ phase: { kind: 'settled' }, step: 1, found: 12, toCheck: 0 }));
    expect(said()).toBe('All checked');
    harness.set(teachState({ phase: { kind: 'reading' }, step: 2, found: 12 }));
    expect(harness.host.querySelector('.asi-book-bar__teach')?.getAttribute('data-busy')).toBe('true');
  });
});

describe('the question by the statblock asked about', () => {
  it('asks by its first part whether it is a statblock, frames every part numbered, and passes the answer on', () => {
    const asked = teacher();
    harness = renderInBook(React.createElement(TeachOverlay, { page: 4, size: SIZE }), book(), null, teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 12 }), 4, {}, { teacher: asked });
    expect(harness.host.querySelector('.asi-teach-card__question')?.textContent).toBe('Is this a statblock?');
    expect([...harness.host.querySelectorAll('.asi-teach-asked')].map((frame) => frame.textContent)).toEqual(['1']);
    harness.click(buttonNamed(harness, 'Yes'));
    harness.click(buttonNamed(harness, 'No'));
    expect(asked.answer.mock.calls).toEqual([['yes'], ['no']]);
  });

  it('lines the question up with the right side of a statblock on the right of its page, so it stays on the page', () => {
    const right: Candidate = { parts: [{ page: 4, rect: [400, 72, 560, 400] }], certainty: 0.6 };
    harness = renderInBook(React.createElement(TeachOverlay, { page: 4, size: SIZE }), book(), null, teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: right } }, step: 1, found: 2 }), 4, {}, { teacher: teacher(), teaches: true });
    const card = harness.host.querySelector<HTMLElement>('.asi-teach-card');
    expect([card?.style.left, card?.style.right]).toEqual(['', `${(52 / 612) * 100}%`]);
  });

  it('shows on the page of a further part only that part, and boxes the statblock anew on Adjust, the question put away meanwhile', () => {
    harness = renderInBook(React.createElement(TeachOverlay, { page: 5, size: SIZE }), book(), null, teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 12 }), 4, {}, { teacher: teacher(), teaches: true });
    expect([...harness.host.querySelectorAll('.asi-teach-asked')].map((frame) => frame.textContent)).toEqual(['2']);
    expect(harness.host.querySelector('.asi-teach-card')).toBeNull();
    harness.unmount();
    harness = renderInBook(React.createElement(TeachOverlay, { page: 4, size: SIZE }), book(), null, teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 12 }), 4, {}, { teacher: teacher(), teaches: true });
    harness.click(buttonNamed(harness, 'Adjust'));
    expect(harness.viewer().tool).toEqual({ kind: 'box', for: 'adjust', drag: null });
    expect(harness.host.querySelector('.asi-teach-card')).toBeNull();
  });

  it('puts only the question whether a box is a statblock where a value question is due on the same page, until it is answered', () => {
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(4, 'Ogre', {}, ['field-check:hp'])], CHOICE);
    const asking = renderInBook(React.createElement(TeachOverlay, { page: 4, size: SIZE }), draft, null, teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 2 }), 4, {}, { teacher: teacher(), teaches: true });
    unloadAfterTest(() => asking.unmount());
    const cards = (): (string | null | undefined)[] => [...asking.host.querySelectorAll('.asi-teach-card')].map((card) => card.querySelector('.asi-value-card__field, .asi-teach-card__question')?.textContent);
    expect(cards()).toEqual(['Is this a statblock?']);
    asking.set(teachState({ phase: { kind: 'settled' }, step: 2, found: 2, toCheck: 1 }));
    expect(cards()).toEqual(['HP']);
  });

  it('numbers the parts of the statblock drawn last while statblocks are drawn, in one colour', () => {
    const drawing = { parts: [{ page: 2, rect: [36, 400, 300, 760] as const }, { page: 2, rect: [320, 72, 580, 200] as const }] };
    harness = renderInBook(React.createElement(TeachOverlay, { page: 2, size: SIZE }), book(), null, { teach: { state: { phase: { kind: 'settled' }, step: 2, found: 3, toCheck: null, fixes: [] }, drawing, fixes: [], result: null } }, 2, {}, { teacher: teacher(), teaches: true });
    expect(harness.host.querySelectorAll('.asi-teach-part')).toHaveLength(0);
    harness.unmount();
    harness = renderInBook(React.createElement(() => {
      const { dispatch } = useBookView();
      React.useEffect(() => dispatch({ type: 'addBox', for: 'teach' }), [dispatch]);
      return React.createElement(TeachOverlay, { page: 2, size: SIZE });
    }), book(), null, { teach: { state: { phase: { kind: 'settled' }, step: 2, found: 3, toCheck: null, fixes: [] }, drawing, fixes: [], result: null } }, 2, {}, { teacher: teacher(), teaches: true });
    expect([...harness.host.querySelectorAll('.asi-teach-part')].map((part) => part.textContent)).toEqual(['1Part 1', '2Part 2']);
  });
});

describe('the view while a book is taught', () => {
  function Follow(): null {
    const { viewer, dispatch } = useBookView();
    useTeaching(viewer, dispatch);
    return null;
  }

  it('goes on where teaching was left, and turns to the statblock asked about once statblocks are no longer drawn', () => {
    const taught = teacher();
    harness = renderInBook(React.createElement(Follow), book(), null, teachState({}), 0, {}, { teacher: taught, teaches: true });
    expect(taught.resume).toHaveBeenCalledTimes(1);
    harness.set(teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: { ...ASKED, parts: [{ page: 4, rect: [36, 72, 300, 400] }] } } }, step: 1, found: 2 }));
    expect([harness.viewer().page, harness.viewer().shown]).toEqual([4, 'statblock-4']);
  });

  it('stays where the user is when a fix, not a box, brings the question whether a box is a statblock', () => {
    harness = renderInBook(React.createElement(Follow), book(), null, teachState({}), 1, {}, { teacher: teacher(), teaches: true });
    const fix = { statblock: { parts: [{ page: 1, rect: [36, 72, 300, 400] as const }] }, key: 'hp', value: { kind: 'typed', text: '9' } } as const;
    harness.set({ teach: { ...teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 2 }).teach, fixes: [fix] } });
    expect(harness.viewer().page).toBe(1);
  });

  it('stays where the user is when the quiet read as the book opens, before any step, brings the question whether a box is a statblock', () => {
    harness = renderInBook(React.createElement(Follow), book(), null, teachState({}), 1, {}, { teacher: teacher(), teaches: true });
    harness.set(teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 0, toCheck: 0 }));
    expect(harness.viewer().page).toBe(1);
  });

  it('does not go on with teaching a scanned book before its pages are recognised', () => {
    const taught = teacher();
    harness = renderInBook(React.createElement(Follow), book(), null, teachState({}), 0, {}, { teacher: taught, teaches: false });
    expect(taught.resume).not.toHaveBeenCalled();
  });

  it('stays on the page while statblocks are drawn there', () => {
    harness = renderInBook(React.createElement(() => {
      const { viewer, dispatch } = useBookView();
      React.useEffect(() => dispatch({ type: 'addBox', for: 'teach' }), [dispatch]);
      useTeaching(viewer, dispatch);
      return null;
    }), book(), null, teachState({}), 0, {}, { teacher: teacher(), teaches: true });
    harness.set(teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 2 }));
    expect(harness.viewer().page).toBe(0);
  });
});
