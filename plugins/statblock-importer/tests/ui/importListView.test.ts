// @vitest-environment jsdom
import React from 'react';
import type { App } from 'obsidian';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { Strip } from '../../src/ui/scan/book/Strip';
import { TokenList } from '../../src/ui/scan/book/TokenList';
import { ART, BAT, book, everythingIn } from '../scanJob/bookSaveSupport';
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
  return view.host;
}

const tab = (host: HTMLElement, name: string): Element | undefined => [...host.querySelectorAll('.asi-strip-tabs .asi-segmented__option')].find((each) => each.textContent?.startsWith(name));
/** The tokens in the grid, by name, those imported marked. */
const cells = (host: HTMLElement): string[] => [...host.querySelectorAll<HTMLElement>('.asi-token-cell')].map((cell) => `${cell.querySelector<HTMLTextAreaElement>('textarea')?.value ?? cell.querySelector('.asi-token-cell__name')?.textContent ?? ''}${cell.dataset.done === undefined ? '' : ' (imported)'}`);

const rows = (host: HTMLElement): string[] => [...host.querySelectorAll('.asi-list-head, .asi-import-row')].map((row) => [...row.querySelectorAll('.asi-import-row__name, .asi-import-row__page, .asi-import-row__said')].map((part) => part.textContent).join('|') || `# ${row.textContent}`);
const act_ = (host: HTMLElement, name: string, label: string): Element | null | undefined => [...host.querySelectorAll('.asi-import-row')].find((row) => row.textContent?.includes(name))?.querySelector(`[aria-label="${label}"]`);

describe('the statblocks in the strip', () => {
  it('shows what waits over what was imported, each with its page and the day it was', () => {
    const host = list(later());
    expect(rows(host)).toEqual(['# To import', 'Goblin|Page 4', '# Imported', 'Aboleth|Page 2|May 7, 2001']);
    expect([...host.querySelectorAll('.asi-segmented__option')].map((each) => each.textContent)).toEqual(['Statblocks (1)', 'Tokens']);
  });

  it('takes one off, opens the note of one imported, and offers to import none again that the user has', () => {
    const openLinkText = vi.fn(async () => undefined);
    const host = list(later(), 4, { workspace: { openLinkText } } as unknown as App);
    view?.click(act_(host, 'Goblin', 'Take off the list'));
    expect(rows(host)[0]).toBe('# Imported');
    expect(host.textContent).toContain('Draw a box around a statblock on the page.');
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
    expect(rows(host).slice(3)).toEqual(['Aboleth|Page 2|May 7, 2001 · Deleted since']);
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

  it('opens a statblock in the list\'s place with the pages left as they are, and gives the list back', () => {
    const host = list(later());
    const page = view?.viewer().page;
    view?.click(host.querySelector('[aria-label="Show Goblin"]'));
    const away = (): boolean[] => [...host.querySelectorAll<HTMLElement>('.asi-side-stage__side')].map((side) => side.dataset.away !== undefined);
    expect([view?.viewer().page, view?.viewer().shown, away()]).toEqual([page, 'statblock-3', [true, false]]);
    view?.click(host.querySelector('.asi-back-bar__back'));
    expect([view?.viewer().shown, away(), rows(host).length]).toEqual([null, [false], 4]);
  });

  it('leads to a statblock\'s page by its page alone, and stays the list', () => {
    const host = list(later());
    view?.click([...host.querySelectorAll('.asi-import-row__page')].find((each) => each.textContent === 'Page 2'));
    expect([view?.viewer().page, view?.viewer().shown]).toEqual([1, null]);
  });

  it('asks for art of a statblock without any where its ring stands empty', () => {
    const host = list(later());
    view?.click(act_(host, 'Goblin', 'Pick art'));
    expect(view?.viewer().tool).toEqual({ kind: 'crop', for: { kind: 'art', statblockId: 'statblock-3' }, drag: null });
  });
});

describe('the tokens in the strip', () => {
  /** Goblin\'s art picked from a page beside the bat imported before, and Ogre\'s token drawn. */
  const dressed = (): BookDraft => apply(later(), { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }, { type: 'toggle', id: 'statblock-5' }, { type: 'addToken', name: 'Ogre', statblock: 'statblock-5', crop: ART });

  it('are all an import makes, a statblock\'s art too, each with a sign where it belongs to one', () => {
    const host = list(dressed());
    view?.click(tab(host, 'Tokens'));
    expect([tab(host, 'Tokens')?.textContent, cells(host).sort()]).toEqual(['Tokens (2)', ['Cave bat (imported)', 'Goblin', 'Ogre']]);
    expect([...host.querySelectorAll('.asi-token-cell__of')].map((sign) => sign.getAttribute('aria-label')).sort()).toEqual(['Statblock: Goblin', 'Statblock: Ogre']);
  });

  it('open large in the grid\'s place, and lead on to the statblock they belong to', () => {
    const host = list(dressed());
    view?.click(tab(host, 'Tokens'));
    view?.click(host.querySelector('[aria-label="Show Goblin"]'));
    expect(host.querySelector('.asi-open-token .asi-open-token__name')?.textContent).toBe('Goblin');
    view?.click([...host.querySelectorAll('.asi-open-token button')].find((button) => button.textContent === 'Statblock: Goblin'));
    expect([view?.viewer().mode, view?.viewer().shown]).toEqual(['statblocks', 'statblock-3']);
  });

  it('close with the token that is removed or taken back, and give the grid back for one drawn', () => {
    const host = list(dressed());
    view?.click(tab(host, 'Tokens'));
    view?.click(host.querySelector('[aria-label="Show Ogre"]'));
    view?.click([...host.querySelectorAll('.asi-open-token button')].find((button) => button.textContent === 'Remove token'));
    expect([host.querySelector('.asi-open-token'), cells(host).length]).toEqual([null, 2]);
    view?.click(host.querySelector('[aria-label="Show Cave bat"]'));
    expect(host.querySelector('.asi-open-token')).not.toBeNull();
    // Made off the pages, by a click on its creature or beside the grid, it closes nothing.
    view?.edit({ type: 'addToken', name: 'Newt', crop: ART });
    expect(host.querySelector('.asi-open-token')).not.toBeNull();
    view?.dispatch({ type: 'dragEnd' });
    expect([host.querySelector('.asi-open-token'), cells(host)]).toEqual([null, expect.arrayContaining(['Newt'])]);
    view?.click(host.querySelector('[aria-label="Show Newt"]'));
    const newt = view?.draft().tokens.find(({ name }) => name === 'Newt');
    view?.edit({ type: 'removeToken', id: newt?.id ?? '' });
    expect([view?.viewer().token, host.querySelector('.asi-open-token')]).toEqual([null, null]);
  });

  it('each say the statblock they belong to, also where two are of one', () => {
    const host = list(apply(dressed(), { type: 'addToken', name: 'Ogre chief', statblock: 'statblock-5', crop: ART }));
    view?.click(tab(host, 'Tokens'));
    expect([...host.querySelectorAll('.asi-token-cell__of')].map((sign) => sign.getAttribute('aria-label')).sort()).toEqual(['Statblock: Goblin', 'Statblock: Ogre', 'Statblock: Ogre']);
  });
});

describe('a value pointed at in a statblock opened from the list', () => {
  it('turns the pages to it', () => {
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

  it('keeps its place among the tokens of its page', () => {
    const host = document.body;
    view = renderInBook(React.createElement(TokenList), apply(later(), { type: 'addToken', name: 'Newt', crop: ART }, { type: 'addToken', name: 'Toad', crop: ART }), null, {}, 4);
    const order = (): (string | undefined)[] => [...host.querySelectorAll<HTMLTextAreaElement>('[data-token] textarea')].map((field) => field.value);
    const before = order();
    const field = [...host.querySelectorAll<HTMLTextAreaElement>('[data-token] textarea')].find((each) => each.value === 'Newt');
    React.act(() => field?.focus());
    expect([order(), before.indexOf('Toad') - before.indexOf('Newt')]).toEqual([before, 1]);
  });
});
