// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { StoredBook } from '../../src/app/online/gm/book/bookStore';
import { EMPTY_BOOK } from '../../src/app/online/gm/book/bookStore';
import { SHARED_NOTES_TAB } from '../../src/app/react/components/playerNotes/SharedNotes';

const books = new Map<string, StoredBook>();
const listeners = new Set<() => void>();
vi.mock('../../src/app/campaigns/inventory/campaignInventories', () => ({
  inventoryAt: (_app: unknown, { key }: { key: string }) => books.get(key) ?? EMPTY_BOOK,
  onInventoryChange: (_app: unknown, _campaign: string, listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
  onOwnersChange: () => () => undefined,
}));
vi.mock('../../src/app/campaigns/inventory/inventoryOwners', () => ({
  ownersOfNote: (_app: unknown, path: string) => (path === 'Mira.md' ? [{ campaignId: 'c', campaignName: 'Cairn', characterId: 'lib-mira', characterName: 'Mira', playerId: 'p1', playerName: 'Ana' }] : []),
}));

const ROSTER = [{ id: 'p1', name: 'Ana' }, { id: 'benbenbenbenbenbenbe', name: 'Ben' }, { id: 'cycycycycycycycycycy', name: 'Cy' }];
let roster = ROSTER;
const rosterListeners = new Set<() => void>();
vi.mock('../../src/app/campaigns/players/CampaignPlayers', () => ({
  CampaignPlayers: { forApp: () => ({ of: () => ({ players: roster }), onChange: (listener: () => void) => (rosterListeners.add(listener), () => rosterListeners.delete(listener)) }) },
}));

const app = {} as App;
const id = (n: number): string => n.toString(16).padStart(24, '0');
const cards = (): string[] => [...document.querySelectorAll('.atlas-shared-note__title')].map((title) => title.textContent ?? '');
const card = (title: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('.atlas-shared-note')].find((one) => one.querySelector('.atlas-shared-note__title')?.textContent === title);
  if (found === undefined) throw new Error(`No card ${title}`);
  return found;
};
const byline = (title: string): string[] => [...card(title).querySelectorAll('.atlas-shared-note__byline > span')].map((part) => part.textContent ?? '');
const show = (): void => void render(<SHARED_NOTES_TAB.Panel app={app} notePath="Mira.md" rowEnd={null} />);

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  cleanup();
  books.clear();
  roster = ROSTER;
});

describe('the tab with what a player shares', () => {
  it('stands beside the notes of characters that have a player', () => {
    expect(SHARED_NOTES_TAB.shows(app, 'Mira.md')).toBe(true);
    expect(SHARED_NOTES_TAB.shows(app, 'Orc.md')).toBe(false);
  });

  it('builds the player\'s words from their text alone: no link, image, HTML or code block of theirs does anything in the GM\'s vault', () => {
    const body = 'See [[Secret]], [web](https://example.com) and ![](https://example.com/a.png)\n<img src=x onerror=alert(1)>\n```dataviewjs\napp.vault\n```\n**bold**';
    books.set('player:p1', { ...EMPTY_BOOK, notes: [{ id: id(1), title: '<b>Title</b>', body, at: 1, shared: 'gm' }, { id: id(2), title: 'Private', body: 'MINE ALONE', at: 2 }] });
    show();
    fireEvent.click(card('<b>Title</b>'));
    const dialog = screen.getByRole('dialog', { name: '<b>Title</b>' });
    expect(document.querySelectorAll('a, img, script, iframe, b, pre')).toHaveLength(0);
    expect(dialog.textContent).toContain('See Secret, web and ![](https://example.com/a.png)');
    expect(dialog.querySelector('strong')?.textContent).toBe('bold');
    // Its close button is all there is to press.
    expect(within(dialog).getAllByRole('button')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('MINE ALONE');
  });

  it('shows a note and a pin of one id each', () => {
    const failed = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    books.set('player:p1', { ...EMPTY_BOOK, notes: [{ id: id(1), title: 'The ford', body: '', at: 1, shared: 'gm' }], pins: [{ id: id(1), x: 0, y: 0, kind: 'note', title: 'The mill', body: '', shared: 'gm' }] });
    show();
    expect(cards()).toEqual(['The ford', 'The mill']);
    expect(failed).not.toHaveBeenCalled();
    failed.mockRestore();
  });

  it('follows what is shared while it is open', () => {
    show();
    expect(screen.getByText(/Ana shares nothing/)).toBeTruthy();
    books.set('lib-mira', { ...EMPTY_BOOK, pins: [{ id: id(3), x: 0, y: 0, kind: 'danger', title: 'Bad bridge', body: 'Two planks gone', shared: 'all' }] });
    act(() => listeners.forEach((listener) => listener()));
    expect(byline('Bad bridge')).toEqual(['Pin: Danger', 'Everyone']);
  });

  it('holds what is shared with the GM and other players, naming them, and never what is shared with players alone', () => {
    const shared = (n: number, title: string, readers: readonly string[]): StoredBook['notes'][number] => ({ id: id(n), title, body: '', at: 10 - n, shared: readers });
    books.set('player:p1', { ...EMPTY_BOOK, notes: [shared(1, 'For Ben and me', ['gm', 'benbenbenbenbenbenbe']), shared(2, 'For Cy alone', ['cycycycycycycycycycy']), shared(3, 'For all three', ['benbenbenbenbenbenbe', 'cycycycycycycycycycy', 'gm'])] });
    show();
    expect(cards()).toEqual(['For Ben and me', 'For all three']);
    expect(document.body.textContent).not.toContain('For Cy alone');
    expect(byline('For Ben and me')).toEqual(['You and Ben']);
    expect(byline('For all three')).toEqual(['You, Ben, and Cy']);
  });

  it('follows a reader renamed or taken out of the campaign while it is open', () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [{ id: id(1), title: 'For Ben and me', body: '', at: 1, shared: ['benbenbenbenbenbenbe', 'gm'] }] });
    show();
    const meta = (): string | undefined => byline('For Ben and me')[0];
    expect(meta()).toBe('You and Ben');
    roster = ROSTER.map((player) => (player.name === 'Ben' ? { ...player, name: 'Benjamin' } : player));
    act(() => rosterListeners.forEach((listener) => listener()));
    expect(meta()).toBe('You and Benjamin');
    roster = ROSTER.filter(({ name }) => name !== 'Ben');
    act(() => rosterListeners.forEach((listener) => listener()));
    expect(meta()).toBe('Only you');
  });

  const written = (n: number, title: string, body: string, more: Partial<StoredBook['notes'][number]> = {}): StoredBook['notes'][number] => ({ id: id(n), title, body, at: n, shared: 'gm', ...more });
  const search = (query: string): void => void fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } });

  it('searches titles, text and folders, and marks what it finds', () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, 'Fährmann', 'Knows the river'), written(2, 'Debts', 'Owed to the **fahrmann**'), written(3, 'Mira', '', { folder: 'Fahrmannsgilde' }), written(4, 'Iron', 'Nothing here')] });
    show();
    search('fahrmann');
    expect(cards()).toEqual(['Mira', 'Debts', 'Fährmann']);
    expect([...document.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['fahrmann', 'Fährmann']);
    search('no such word');
    expect(cards()).toEqual([]);
    expect(screen.getByText('Nothing found.')).toBeTruthy();
  });

  it('shows one folder\'s notes, and all again once its last note went elsewhere', () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, 'Durn', '', { folder: 'People' }), written(2, 'The ford', '')] });
    show();
    fireEvent.click(screen.getByRole('button', { name: /People/, pressed: false }));
    expect(cards()).toEqual(['Durn']);
    // Within a folder no card names it.
    expect(byline('Durn')).toEqual(['Only you']);
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, 'Durn', ''), written(2, 'The ford', '')] });
    act(() => listeners.forEach((listener) => listener()));
    expect(cards()).toEqual(['The ford', 'Durn']);
  });

  it('orders the notes as asked, and keeps that for the next character\'s tab', () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, 'B', '', { place: 1 }), written(2, 'C', '', { place: 0 }), written(3, 'A', '', { place: 2 })] });
    show();
    expect(cards()).toEqual(['A', 'C', 'B']);
    const order = (label: string): void => {
      fireEvent.click(screen.getByRole('combobox'));
      fireEvent.click(screen.getByRole('option', { name: label }));
    };
    order('Name');
    expect(cards()).toEqual(['A', 'B', 'C']);
    order('Player’s order');
    expect(cards()).toEqual(['C', 'B', 'A']);
    cleanup();
    show();
    expect(cards()).toEqual(['C', 'B', 'A']);
    order('Last changed');
  });

  it('opens a note at full size, follows a link to another shared note, and gives the focus back to the card', async () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, 'Debts', 'Twelve silver'), written(2, 'The ford', 'See [[debts#Durn|what he owes]] and [[Mine]]'), { id: id(3), title: 'Mine', body: '', at: 3 }] });
    show();
    fireEvent.click(card('The ford'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'what he owes' }));
    expect(screen.getByRole('dialog', { name: 'Debts' }).textContent).toContain('Twelve silver');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(document.activeElement).toBe(card('The ford'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('closes an open note its player stops sharing', async () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, 'Debts', 'Twelve silver'), written(2, 'The ford', '')] });
    show();
    fireEvent.click(card('Debts'));
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(2, 'The ford', '')] });
    const before = books.get('player:p1') ?? EMPTY_BOOK;
    act(() => listeners.forEach((listener) => listener()));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(document.querySelector('.atlas-shared-notes'));
    // Shared once more it waits to be opened.
    books.set('player:p1', { ...before, notes: [...before.notes, written(1, 'Debts', 'Twelve silver')] });
    act(() => listeners.forEach((listener) => listener()));
    expect(cards()).toContain('Debts');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lets go of the keys as soon as it fades away, and a card pressed again meanwhile opens it anew', () => {
    MotionGlobalConfig.skipAnimations = false;
    try {
      books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, 'Debts', 'Twelve silver')] });
      show();
      fireEvent.click(card('Debts'));
      const leaving = screen.getByRole('dialog');
      expect(document.activeElement).toBe(leaving);
      fireEvent.keyDown(leaving, { key: 'Escape' });
      const heard = vi.fn();
      document.body.addEventListener('keydown', heard);
      fireEvent.keyDown(card('Debts'), { key: 'Escape' });
      document.body.removeEventListener('keydown', heard);
      expect(heard).toHaveBeenCalledOnce();
      fireEvent.click(card('Debts'));
      expect(document.activeElement).not.toBe(leaving);
      expect(document.activeElement?.getAttribute('role')).toBe('dialog');
    } finally {
      MotionGlobalConfig.skipAnimations = true;
    }
  });

  it('says of a note without a name or text that it has none', () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [written(1, '', '')] });
    show();
    expect(card('Untitled').textContent).toContain('Nothing written yet.');
  });
});
