// @vitest-environment jsdom
import React, { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ExtractionState } from '../../src/extract/extractionState';
import { draw, shelf } from '../tokens/tokenWork';
import '../support/panelDom';
import { button, overlayFor, panels, settle } from './overlaySupport';

// What counts here is when the import's card is put away, not how the book is drawn.
vi.mock('../../src/ui/panel/BookShell', () => ({ BookShell: (): React.JSX.Element => React.createElement('p', { className: 'book' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

/** What an import that wrote nothing leaves to take back. */
const LAST_IMPORT: NonNullable<ExtractionState['lastImport']> = { files: [], made: [], changed: new Map(), removed: [], stamps: new Map(), before: { saved: [], library: [], imported: {} } };

/** A book with a token drawn, open in its panel over Atlas's view, whose import the test ends as `ScanBook` ends one. */
async function bookShown() {
  const book = await shelf().open('a');
  draw(book.work, 'Token 1');
  const { overlay, stand } = overlayFor([book.job]);
  await overlay.show(book.job.sha256);
  await settle();
  const store = book.work.store as unknown as { setState(state: Partial<ExtractionState>): void; getState(): ExtractionState };
  return {
    overlay,
    stand,
    show: async (): Promise<void> => { await overlay.show(book.job.sha256); await settle(); },
    imported: (): void => act(() => store.setState({ step: 'saved', saving: { kind: 'idle' }, lastImport: LAST_IMPORT })),
    lastImport: (): ExtractionState['lastImport'] => store.getState().lastImport,
    step: (): ExtractionState['step'] => store.getState().step,
    close: async (): Promise<void> => { act(() => button(panels()[0]!.frame, 'Close (W)').click()); await settle(); },
  };
}

describe('an import\'s card', () => {
  it('stays while a page shows the book, and is put away once the book\'s panel closes, the import kept to take back', async () => {
    const book = await bookShown();
    book.imported();
    act(() => button(panels()[0]!.frame, 'Stash (M)').click());
    await book.show();
    expect(book.step()).toBe('saved');
    await book.close();
    expect([book.step(), book.lastImport()]).toEqual(['book', LAST_IMPORT]);
  });

  it('stays when the book\'s panel moves over another of Atlas\'s views, its page mounted anew there', async () => {
    const book = await bookShown();
    book.imported();
    book.stand.views.open();
    await book.show();
    expect([panels().length, book.step()]).toEqual([1, 'saved']);
  });

  it('of an import that ended while no page showed the book waits for the next page that shows it', async () => {
    const book = await bookShown();
    act(() => book.stand.closeView());
    expect(book.overlay.booksOpen).toEqual([]);
    book.imported();
    book.stand.views.open();
    await book.show();
    expect([book.overlay.booksOpen.length, book.step()]).toEqual([1, 'saved']);
    await book.close();
    expect(book.step()).toBe('book');
  });
});
