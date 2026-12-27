// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
const show = (): void => void render(<SHARED_NOTES_TAB.Panel app={app} notePath="Mira.md" rowEnd={null} />);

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

  it('shows the player\'s words as plain text: no link, image, HTML or code of theirs does anything in the GM\'s vault', () => {
    const body = 'See [[Secret]] and ![](https://example.com/a.png)\n<img src=x onerror=alert(1)>\n```dataviewjs\napp.vault\n```\n**bold**';
    books.set('player:p1', { ...EMPTY_BOOK, notes: [{ id: id(1), title: '<b>Title</b>', body, at: 1, shared: 'gm' }, { id: id(2), title: 'Private', body: 'MINE ALONE', at: 2 }] });
    show();
    expect(screen.getByRole('heading', { name: '<b>Title</b>' })).toBeTruthy();
    expect(document.querySelectorAll('a, img, script, iframe, b, code')).toHaveLength(0);
    expect(document.body.textContent).toContain('See Secret and ![](https://example.com/a.png)');
    expect(document.body.textContent).not.toContain('MINE ALONE');
  });

  it('shows a note and a pin of one id each', () => {
    const failed = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    books.set('player:p1', { ...EMPTY_BOOK, notes: [{ id: id(1), title: 'The ford', body: '', at: 1, shared: 'gm' }], pins: [{ id: id(1), x: 0, y: 0, kind: 'note', title: 'The mill', body: '', shared: 'gm' }] });
    show();
    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['The ford', 'The mill']);
    expect(failed).not.toHaveBeenCalled();
    failed.mockRestore();
  });

  it('follows what is shared while it is open', () => {
    show();
    expect(screen.getByText(/Ana shares nothing/)).toBeTruthy();
    books.set('lib-mira', { ...EMPTY_BOOK, pins: [{ id: id(3), x: 0, y: 0, kind: 'danger', title: 'Bad bridge', body: 'Two planks gone', shared: 'all' }] });
    act(() => listeners.forEach((listener) => listener()));
    expect(screen.getByRole('heading', { name: 'Bad bridge' })).toBeTruthy();
    expect(screen.getByText('Pin: Danger · Everyone')).toBeTruthy();
  });

  it('holds what is shared with the GM and other players, naming them, and never what is shared with players alone', () => {
    const shared = (n: number, title: string, readers: readonly string[]): StoredBook['notes'][number] => ({ id: id(n), title, body: '', at: 10 - n, shared: readers });
    books.set('player:p1', { ...EMPTY_BOOK, notes: [shared(1, 'For Ben and me', ['gm', 'benbenbenbenbenbenbe']), shared(2, 'For Cy alone', ['cycycycycycycycycycy']), shared(3, 'For all three', ['benbenbenbenbenbenbe', 'cycycycycycycycycycy', 'gm'])] });
    show();
    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual(['For Ben and me', 'For all three']);
    expect(document.body.textContent).not.toContain('For Cy alone');
    expect(document.querySelectorAll('.atlas-shared-notes__meta')[0]?.textContent).toMatch(/^You and Ben · /);
    expect(document.querySelectorAll('.atlas-shared-notes__meta')[1]?.textContent).toMatch(/^You, Ben, and Cy · /);
  });

  it('follows a reader renamed or taken out of the campaign while it is open', () => {
    books.set('player:p1', { ...EMPTY_BOOK, notes: [{ id: id(1), title: 'For Ben and me', body: '', at: 1, shared: ['benbenbenbenbenbenbe', 'gm'] }] });
    show();
    const meta = (): string | null | undefined => document.querySelector('.atlas-shared-notes__meta')?.textContent;
    expect(meta()).toMatch(/^You and Ben · /);
    roster = ROSTER.map((player) => (player.name === 'Ben' ? { ...player, name: 'Benjamin' } : player));
    act(() => rosterListeners.forEach((listener) => listener()));
    expect(meta()).toMatch(/^You and Benjamin · /);
    roster = ROSTER.filter(({ name }) => name !== 'Ben');
    act(() => rosterListeners.forEach((listener) => listener()));
    expect(meta()).toMatch(/^Only you · /);
  });
});
