// @vitest-environment jsdom
import React from 'react';
import type { App } from 'obsidian';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { Strip } from '../../src/ui/scan/book/Strip';
import { TokenList } from '../../src/ui/scan/book/TokenList';
import { viewerReducer, initialViewer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';
import { statblocksInView } from '../../src/ui/scan/book/shownStatblock';
import { BAT, book, everythingIn } from '../scanJob/bookSaveSupport';
import { renderInBook, type BookHarness } from './bookViewHarness';

const apply = (draft: BookDraft, ...actions: DraftAction[]): BookDraft => actions.reduce(draftReducer, draft);

/** Aboleth and a bat imported on a day long gone, Goblin ticked since, Ogre never. */
function later(): BookDraft {
  const first = apply(book(), { type: 'toggle', id: 'statblock-3' }, { type: 'toggle', id: 'statblock-5' }, { type: 'addToken', name: 'Cave bat', crop: BAT });
  const recorded = apply(first, {
    type: 'recordSaved',
    saved: [{ of: { kind: 'note', id: 'statblock-1' }, path: 'Bestiary/Aboleth.md', written: 'w', made: 'm' }],
    library: [{ of: { kind: 'token', id: first.tokens[0]?.id ?? '' }, tokenId: 'a1', imagePath: 'Atlas/bat.webp', made: { art: '4|10.00,10.00,74.00,74.00', name: 'Cave bat', statblockPath: null } }],
  });
  return apply(recorded, { type: 'imported', from: recorded, finished: everythingIn(recorded), at: new Date(2001, 4, 7).getTime() }, { type: 'toggle', id: 'statblock-3' });
}

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
});

let view: BookHarness | null = null;
afterEach(() => view?.unmount());

function list(draft: BookDraft, page = 4, app?: App): HTMLElement {
  view = renderInBook(React.createElement(Strip, { onUndo: () => undefined }), draft, null, {}, page, app ? { app } : {});
  view.click([...view.host.querySelectorAll('.asi-segmented__option')].find((tab) => tab.textContent?.startsWith('Import list')));
  return view.host;
}

const rows = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-list-head, .asi-import-row')].map((row) => [...row.querySelectorAll('.asi-import-row__name, .asi-import-row__page, .asi-import-row__said')].map((part) => part.textContent).join('|') || `# ${row.textContent}`);
const act_ = (host: HTMLElement, name: string, label: string): Element | null | undefined => [...host.querySelectorAll('.asi-import-row')].find((row) => row.textContent?.includes(name))?.querySelector(`[aria-label="${label}"]`);

describe('the import list in the strip', () => {
  it('shows what waits over what was imported, each with its page and the day it was', () => {
    const host = list(later());
    expect(rows(host)).toEqual(['# To import', 'Goblin|Page 4', '# Imported', 'Aboleth|Page 2|May 7, 2001', 'Cave bat|Page 5|May 7, 2001']);
    expect([...host.querySelectorAll('.asi-segmented__option')].map((tab) => tab.textContent)).toContain('Import list (1)');
  });

  it('takes one off, opens the note of one imported, and offers to import none again that the user has', () => {
    const openLinkText = vi.fn(async () => undefined);
    const host = list(later(), 4, { workspace: { openLinkText } } as unknown as App);
    view?.click(act_(host, 'Goblin', 'Take off the list'));
    expect(rows(host)[0]).toBe('# Imported');
    expect(host.textContent).toContain('Tick statblocks on the pages');
    view?.click(act_(host, 'Aboleth', 'Open note'));
    expect(openLinkText.mock.calls).toEqual([['Bestiary/Aboleth.md', '', 'tab']]);
    expect(host.querySelector('[aria-label="Import again"]')).toBeNull();
  });

  it('says what was deleted since, as it is deleted, and imports that again', () => {
    vi.useFakeTimers();
    const there = new Set(['Bestiary/Aboleth.md', 'Atlas/bat.webp']);
    const told: (() => void)[] = [];
    const vault = { on: (_: string, tell: () => void) => told.push(tell), offref: () => undefined, getAbstractFileByPath: (path: string) => (there.has(path) ? { path } : null) };
    const host = list(later(), 4, { vault } as unknown as App);
    expect(host.querySelector('[aria-label="Import again"]')).toBeNull();
    there.clear();
    React.act(() => {
      told.forEach((tell) => tell());
      vi.runAllTimers();
    });
    vi.useRealTimers();
    expect(rows(host).slice(3)).toEqual(['Aboleth|Page 2|May 7, 2001 · Deleted since', 'Cave bat|Page 5|May 7, 2001 · Deleted since']);
    expect(act_(host, 'Aboleth', 'Open note')).toBeNull();
    view?.click(act_(host, 'Aboleth', 'Import again'));
    expect(rows(host).slice(0, 2)).toEqual(['# To import', 'Aboleth|Page 2|Update · 1 to check']);
  });

  it('puts a change held back on the list again', () => {
    const host = list(apply(later(), { type: 'setField', id: 'statblock-1', key: 'hp', value: 7 }));
    view?.click(act_(host, 'Aboleth', 'Take off the list'));
    expect(rows(host)).toContain('Aboleth|Page 2|May 7, 2001 · Changed since');
    view?.click(act_(host, 'Aboleth', 'Put on the list'));
    expect(rows(host)[1]).toBe('Aboleth|Page 2|Update · 1 to check');
  });

  it('opens a statblock with the pages left as they are, and leads to its page only by its page', () => {
    const host = list(later());
    const page = view?.viewer().page;
    view?.click(host.querySelector('[aria-label="Show Goblin"]'));
    expect([view?.viewer().page, view?.viewer().shown, view?.viewer().pinned, view?.viewer().side]).toEqual([page, 'statblock-3', true, 'statblock']);
    view?.click([...host.querySelectorAll('.asi-segmented__option')].find((tab) => tab.textContent?.startsWith('Import list')));
    view?.click([...host.querySelectorAll('.asi-import-row__page')].find((each) => each.textContent === 'Page 2'));
    expect([view?.viewer().page, view?.viewer().side]).toEqual([1, 'list']);
  });

  it('asks for art of a statblock without any where its ring stands empty', () => {
    const host = list(later());
    view?.click(act_(host, 'Goblin', 'Pick art'));
    expect(view?.viewer().tool).toEqual({ kind: 'crop', for: { kind: 'art', statblockId: 'statblock-3' }, drag: null });
  });
});

describe('what the list leads to', () => {
  it('is a token among the tokens, on its page, where it is named and mended', () => {
    const host = list(later(), 1);
    view?.click(host.querySelector('[aria-label="Show Cave bat"]'));
    expect([view?.viewer().mode, view?.viewer().page]).toEqual(['tokens', 4]);
  });

  it('is the page of a statblock kept from another as one of its values is pointed at', () => {
    const host = list(later());
    view?.click(host.querySelector('[aria-label="Show Goblin"]'));
    view?.click(host.querySelector('.asi-book-field__point'));
    expect([view?.viewer().tool.kind, view?.viewer().page, view?.viewer().shown]).toEqual(['point', 3, 'statblock-3']);
  });
});

describe('a token named in the list', () => {
  it('stays in its section while the name is typed, and waits once the typing ends', () => {
    const host = document.body;
    view = renderInBook(React.createElement(TokenList), later(), null, {}, 4);
    const field = host.querySelector<HTMLTextAreaElement>('[data-token] textarea');
    const heads = (): (string | null)[] => [...host.querySelectorAll('.asi-list-head')].map((head) => head.textContent);
    React.act(() => field?.focus());
    React.act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, 'Bat swarm');
      field?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect([view.draft().tokens[0]?.name, heads(), document.activeElement === field]).toEqual(['Bat swarm', ['Imported'], true]);
    React.act(() => field?.blur());
    expect(heads()).toEqual([]);
  });
});

describe('a statblock kept in the strip', () => {
  const draft = book();
  const on = (state: ViewerState, ...actions: ViewerAction[]): ViewerState => actions.reduce(viewerReducer, state);
  const shown = (state: ViewerState): string | undefined => statblocksInView(draft.statblocks, state, 8).shown?.id;
  const TURN: ViewerAction = { type: 'step', step: 1, pageCount: 8 };

  it('stays as the pages turn, until another is picked, the list is opened or Escape lets go of it', () => {
    const kept = on(initialViewer(), { type: 'pin', id: 'statblock-5' }, TURN);
    expect(shown(kept)).toBe('statblock-5');
    expect(shown(on(kept, { type: 'select', id: 'statblock-1' }))).toBe('statblock-1');
    expect(on(kept, { type: 'side', side: 'list' }).pinned).toBe(false);
    expect(on(kept, { type: 'cancel' }).pinned).toBe(false);
  });

  it('is the one art is picked for, on whatever page the picture is found, and only once the pages turn for it', () => {
    const picking = on(initialViewer(1), { type: 'select', id: 'statblock-1' }, { type: 'pickArt', statblockId: 'statblock-1' });
    expect(on(picking, { type: 'dragEnd' }, TURN).pinned).toBe(false);
    const found = on(picking, TURN, TURN, { type: 'dragEnd' });
    expect([shown(found), found.pinned, found.tool.kind]).toEqual(['statblock-1', true, 'browse']);
  });
});
