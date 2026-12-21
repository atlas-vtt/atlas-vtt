// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import React from 'react';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;

/** Page 1 holds a statblock without a doubt above one in doubt, page 4 another in doubt. */
function book() {
  return draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [
    fiveE(1, 'Aboleth'),
    { ...fiveE(2, 'Goblin', {}, ['CHA:doubtful']), page: 1 },
    fiveE(4, 'Ogre', {}, ['hp-unchecked']),
  ], CHOICE);
}

let harness: BookHarness | null = null;
afterEach(() => harness?.unmount());

describe('Next to check', () => {
  it('turns to the statblock in doubt and shows it in the strip, the next one in doubt on the same page too, going round', () => {
      harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), book(), null, {}, 0, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings });
    const next = (): void => harness?.click([...harness.host.querySelectorAll('button')].find((button) => button.textContent === 'Next to check'));
    const where = (): [number, string | null] => [harness?.viewer().page ?? -1, harness?.viewer().shown ?? null];

    next();
    expect(where()).toEqual([1, 'statblock-2']);
    next();
    expect(where()).toEqual([4, 'statblock-4']);
    next();
    expect(where()).toEqual([1, 'statblock-2']);
  });
});

describe('Next statblock', () => {
  it('turns to every statblock in turn, in doubt or not, going round, and is disabled in a book without statblocks', () => {
    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), book(), null, {}, 0, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings });
    const button = (): HTMLButtonElement | undefined => [...(harness?.host.querySelectorAll('button') ?? [])].find((each) => each.textContent === 'Next statblock');
    const where = (): [number, string | null] => [harness?.viewer().page ?? -1, harness?.viewer().shown ?? null];

    harness.click(button());
    expect(where()).toEqual([1, 'statblock-1']);
    harness.click(button());
    expect(where()).toEqual([1, 'statblock-2']);
    harness.click(button());
    expect(where()).toEqual([4, 'statblock-4']);
    harness.click(button());
    expect(where()).toEqual([1, 'statblock-1']);
    harness.unmount();

    harness = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined }), draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [], CHOICE), null, {}, 0, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings });
    expect(button()?.disabled).toBe(true);
  });
});
