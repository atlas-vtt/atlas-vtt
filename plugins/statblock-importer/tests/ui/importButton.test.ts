// @vitest-environment jsdom
import { everythingIn } from '../scanJob/bookSaveSupport';
import React from 'react';
import { Menu } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import type { ImportUndo } from '../../src/scanJob/book/importUndo';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { ImportButton } from '../../src/ui/scan/book/ImportButton';
import { bookPdf, fiveE, tickedDraftOf } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const WITH_TOKENS = { tokens: {} } as Atlas;

function book(...actions: DraftAction[]): BookDraft {
  const read = tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(2, 'Goblin'), fiveE(4, 'Ogre'), fiveE(6, 'Hag')], CHOICE);
  return actions.reduce(draftReducer, read);
}

const ART: DraftAction = { type: 'setArt', id: 'statblock-2', art: { kind: 'vault', path: 'Art/goblin.png' } };
const UNTICK_HAG: DraftAction = { type: 'toggle', id: 'statblock-6' };
const IMPORTED: ImportUndo = { files: [], made: [], changed: new Map(), removed: [], stamps: new Map(), before: { saved: [], library: [], imported: {} } };
const NO_UNDO = (): void => undefined;

/** A menu item as the shared stand-in for `obsidian` records it. */
interface ShownItem {
  readonly title: string;
  readonly disabled: boolean;
  readonly handler: ((event: MouseEvent) => unknown) | null;
}

/** The items of the menu the stand-in for `obsidian` showed last. */
function shownItems(): ShownItem[] {
  return (Reflect.get(Menu, 'shown') as { items: ShownItem[] } | null)?.items ?? [];
}

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  Reflect.set(Menu, 'shown', null);
});

function openMenu(harness: BookHarness): ShownItem[] {
  harness.click(harness.host.querySelector('[aria-label="Import choices"]'));
  return shownItems();
}

describe('the book\'s Import choices', () => {
  const pressed = (props: Partial<React.ComponentProps<typeof ImportButton>>, draft: BookDraft): readonly [string, number, string | null] => {
    const shown = renderInBook(React.createElement(ImportButton, { onOptions: () => undefined, onUndo: NO_UNDO, ...props }), draft, WITH_TOKENS);
    const button = shown.host.querySelector('.asi-book-bar__import > .btn');
    shown.click(button);
    const { saveScope } = shown.draft();
    shown.unmount();
    return [saveScope, shown.save.mock.calls.length, button?.getAttribute('aria-disabled') ?? null];
  };
  const SQUARED: DraftAction = { type: 'addToken', name: 'Bat', crop: { page: 1, rect: [10, 10, 60, 60] } };
  const INTO: DraftAction = { type: 'chooseCollection', collectionId: 'monsters' };

  it('takes what waits in the view it stands in, whatever an earlier import took: all of it, or in the token tool the tokens', () => {
    expect(pressed({}, book(INTO, SQUARED, { type: 'chooseScope', scope: 'tokens' }))).toEqual(['ticked', 1, null]);
    expect(pressed({ of: 'tokens' }, book(INTO, SQUARED))).toEqual(['tokens', 1, null]);
    // Nothing ticked: only the tokens are left to import.
    expect(pressed({}, book(INTO, SQUARED, { type: 'tickAll', included: false }))).toEqual(['tokens', 1, null]);
  });

  it('does nothing while nothing waits, and offers its options and no scopes', () => {
    const recorded = book(INTO, { type: 'recordSaved', saved: [1, 2, 4, 6].map((page) => ({ of: { kind: 'note', id: `statblock-${page}` }, path: `Deep Dwellers/${page}.md`, written: 'w', made: 'm' })), library: [] });
    const done = draftReducer(recorded, { type: 'imported', from: recorded, finished: everythingIn(recorded), at: 1 });
    expect(pressed({}, done)).toEqual(['ticked', 0, 'true']);
    expect(pressed({}, draftReducer(done, UNTICK_HAG)), 'one the user has').toEqual(['ticked', 0, 'true']);
    expect(pressed({}, draftReducer(done, { type: 'again', kind: 'statblock', id: 'statblock-6' })), 'one asked for again').toEqual(['ticked', 1, null]);
    view = renderInBook(React.createElement(ImportButton, { onOptions: () => undefined, onUndo: NO_UNDO }), done, WITH_TOKENS);
    expect(openMenu(view).map((item) => item.title)).toEqual(['Import options']);
  });

  it('asks for the folder and collection first for a book never imported into a chosen collection', () => {
    const onOptions = vi.fn();
    view = renderInBook(React.createElement(ImportButton, { onOptions, onUndo: NO_UNDO }), book(ART), WITH_TOKENS);
    view.click(view.host.querySelector('.asi-book-bar__import > .btn'));
    expect([view.save.mock.calls.length, onOptions.mock.calls.length]).toEqual([0, 1]);
    openMenu(view)[0]?.handler?.(new MouseEvent('click'));
    expect(onOptions.mock.calls.length).toBe(2);
  });

  it('ask first, into a chosen collection too, whether a template that lacks fields takes them, until the book was imported once', () => {
    const onOptions = vi.fn();
    const fits = [{ templateId: CHOICE.templateId, has: [], lacks: [{ key: 'lair_xp', statblocks: 2 }], unused: 0, share: 0.9 }];
    const chosen = book({ type: 'chooseCollection', collectionId: 'monsters' });
    view = renderInBook(React.createElement(ImportButton, { onOptions, onUndo: NO_UNDO }), chosen, WITH_TOKENS, { templates: templatesFrom([]), fits });
    view.click(view.host.querySelector('.asi-book-bar__import > .btn'));
    expect([view.save.mock.calls.length, onOptions.mock.calls.length]).toEqual([0, 1]);
    view.unmount();
    view = renderInBook(React.createElement(ImportButton, { onOptions, onUndo: NO_UNDO }), chosen, WITH_TOKENS, { templates: templatesFrom([]), fits: [{ ...fits[0], lacks: [] }] } as never);
    view.click(view.host.querySelector('.asi-book-bar__import > .btn'));
    expect([view.save.mock.calls.length, onOptions.mock.calls.length]).toEqual([1, 1]);
  });

  it('ask first where a book imported before into the vault alone is imported again with Atlas\'s library there, and import at once without it', () => {
    const intoVault: DraftAction = { type: 'recordSaved', saved: [{ of: { kind: 'note', id: 'statblock-1' }, path: 'Deep Dwellers/Aboleth.md', written: 'w', made: 'm' }], library: [] };
    const squared: DraftAction = { type: 'addToken', name: 'Aboleth', crop: { page: 1, rect: [10, 10, 60, 60] } };
    const asked = (tokensOnly: boolean, atlas: Atlas | null): number[] => {
      const onOptions = vi.fn();
      view = renderInBook(React.createElement(ImportButton, { onOptions, onUndo: NO_UNDO, tokensOnly }), book(intoVault, squared), atlas);
      view.click(view.host.querySelector('.asi-book-bar__import > .btn'));
      const calls = [view.save.mock.calls.length, onOptions.mock.calls.length];
      view.unmount();
      view = null;
      return calls;
    };
    expect([asked(false, WITH_TOKENS), asked(true, WITH_TOKENS), asked(false, null), asked(true, null)]).toEqual([[0, 1], [0, 1], [1, 0], [1, 0]]);
  });

  it('take back the book\'s last import, which stays with the book while its panel is closed and shown again, until it is taken back', () => {
    const onUndo = vi.fn();
    view = renderInBook(React.createElement(ImportButton, { onOptions: () => undefined, onUndo }), book(), WITH_TOKENS, { lastImport: IMPORTED });
    const undo = openMenu(view).find((item) => item.title === 'Undo import');
    undo?.handler?.(new MouseEvent('click'));
    expect(onUndo.mock.calls.length).toBe(1);
    view.set({ lastImport: null });
    expect(openMenu(view).map((item) => item.title)).not.toContain('Undo import');
  });
});
