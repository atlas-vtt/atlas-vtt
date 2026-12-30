// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { TeachState } from '../../src/teach/teachMachine';
import type { TeachView } from '../../src/extract/extractionState';
import type { Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { Question } from '../../src/ui/scan/book/Question';
import { TeachOverlay } from '../../src/ui/scan/book/TeachOverlay';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { bookPdf, fiveE, tickedDraftOf } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: null, createMode: 'with', folder: 'Deep Dwellers' } as const;
const SETTINGS = { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings };
const ASKED: Candidate = { parts: [{ page: 4, rect: [36, 72, 300, 400] }], certainty: 0.6 };
const SIZE = { width: 612, height: 792 };

function book(): BookDraft {
  return tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(4, 'Ogre')], CHOICE);
}

function teacher(): { answer: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> } {
  return { answer: vi.fn(async () => undefined), resume: vi.fn(async () => undefined) };
}

const teachState = (state: Partial<TeachState>): { teach: TeachView } => ({ teach: { state: { phase: { kind: 'idle' }, step: 0, found: null, toCheck: null, fixes: [], ...state }, fixes: [], corrections: [], result: null } });
const buttonNamed = (harness: BookHarness, text: string): HTMLButtonElement | undefined => [...harness.host.querySelectorAll('button')].find((button) => button.textContent?.includes(text));

let harness: BookHarness | null = null;
afterEach(() => harness?.unmount());

describe('teaching a book with text in its bar', () => {
  it('says how many questions the reading left before a step, that the book is read again before the first ends, then how many questions are left to check, or that all are', () => {
    const doubted = tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['field-check:name']), fiveE(4, 'Ogre')], CHOICE);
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

describe('the question whether a statblock is one', () => {
  const asking = (draft = book()): BookHarness => {
    const shown = renderInBook(React.createElement(React.Fragment, null, React.createElement(TeachOverlay, { page: 4, size: SIZE }), React.createElement(Question)), draft, null, teachState({ phase: { kind: 'asking', question: { kind: 'statblock', candidate: ASKED } }, step: 1, found: 12 }), 4, {}, { teacher: asked, teaches: true });
    shown.open(draft.statblocks.find(({ page }) => page === 4)?.id ?? '');
    return shown;
  };
  let asked = teacher();

  it('is asked of the statblock shown, framed on its page, and its answer passed on', () => {
    asked = teacher();
    harness = asking();
    expect(harness.host.querySelector('.asi-question__text')?.textContent).toBe('Is this a statblock?');
    expect(harness.host.querySelectorAll('.asi-teach-asked')).toHaveLength(1);
    harness.click(buttonNamed(harness, 'Yes'));
    harness.click(buttonNamed(harness, 'No'));
    expect(asked.answer.mock.calls).toEqual([['yes'], ['no']]);
  });

  it('comes before a question about a value of that statblock, until it is answered', () => {
    const shown = asking(tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(4, 'Ogre', {}, ['field-check:hp'])], CHOICE));
    unloadAfterTest(() => shown.unmount());
    const cards = (): (string | null | undefined)[] => [...shown.host.querySelectorAll('.asi-question')].map((card) => card.querySelector('.asi-value-card__field, .asi-question__text')?.textContent);
    expect(cards()).toEqual(['Is this a statblock?']);
    shown.set(teachState({ phase: { kind: 'settled' }, step: 2, found: 2, toCheck: 1 }));
    expect(cards()).toEqual(['HP']);
  });
});

describe('the view while a book is taught', () => {
  function Follow(): null {
    useTeaching();
    return null;
  }

  it('goes on where teaching was left, but on a scanned book only once its pages are recognised', () => {
    const [text, scanned] = [teacher(), teacher()];
    harness = renderInBook(React.createElement(Follow), book(), null, teachState({}), 0, {}, { teacher: text, teaches: true });
    harness.unmount();
    harness = renderInBook(React.createElement(Follow), book(), null, teachState({}), 0, {}, { teacher: scanned, teaches: false });
    expect([text.resume.mock.calls.length, scanned.resume.mock.calls.length]).toEqual([1, 0]);
  });
});
