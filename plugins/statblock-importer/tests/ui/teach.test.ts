// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { TeachState } from '../../src/teach/teachMachine';
import type { TeachView } from '../../src/extract/extractionState';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { bookPdf, fiveE, tickedDraftOf } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: null, createMode: 'with', folder: 'Deep Dwellers' } as const;
const SETTINGS = { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings };
const ASKED = { statblock: { parts: [{ page: 4, rect: [36, 72, 300, 400] }] } } as const;

function book(): BookDraft {
  return tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(4, 'Ogre')], CHOICE);
}

function teacher(): { resume: ReturnType<typeof vi.fn> } {
  return { resume: vi.fn(async () => undefined) };
}

const teachState = (state: Partial<TeachState>): { teach: TeachView } => ({ teach: { state: { phase: { kind: 'idle' }, step: 0, read: false, toCheck: null, fixes: [], ...state }, fixes: [], corrections: [], result: null } });

let harness: BookHarness | null = null;
afterEach(() => harness?.unmount());

describe('teaching a book with text in its bar', () => {
  it('says how many questions the reading left before a step, that the book is read again before the first ends, then how many questions are left to check, and nothing once none is', () => {
    const doubted = tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['field-check:name']), fiveE(4, 'Ogre')], CHOICE);
    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), doubted, null, teachState({}), 0, SETTINGS, { teacher: teacher(), teaches: true });
    const said = (): string | null => harness?.host.querySelector('.asi-book-bar__teach')?.textContent ?? null;
    expect(said()).toBe('1 to check');
    harness.unmount();
    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), book(), null, teachState({}), 0, SETTINGS, { teacher: teacher(), teaches: true });
    expect(said()).toBe('');
    harness.set(teachState({ phase: { kind: 'reading' }, step: 1 }));
    expect(said()).toBe('Reading…');
    // The fields of a kind the reading is unsure of count by the values asked about: here Ogre's gear, which nothing was read for.
    harness.set(teachState({ phase: { kind: 'asking', question: { ...ASKED, key: 'gear', why: 'empty', certainty: 0 } }, step: 1, read: true, toCheck: 7 }));
    expect(said()).toBe('1 to check');
    harness.set(teachState({ phase: { kind: 'settled' }, step: 1, read: true, toCheck: 0 }));
    expect(said()).toBe('');
    harness.set(teachState({ phase: { kind: 'reading' }, step: 2, read: true }));
    expect(harness.host.querySelector('.asi-book-bar__teach')?.getAttribute('data-busy')).toBe('true');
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
