// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../src/app/api/apiTypes';
import { bookProvider } from '../../src/app/books/bookProvider';
import type { ContextMenuEntry } from '../../src/app/react/root/ContextMenuContext';

const menu = vi.hoisted(() => ({ entries: [] as ContextMenuEntry[] }));

vi.mock('../../src/app/react/root/ContextMenuContext', () => ({
  openContextMenuGlobal: (entries: ContextMenuEntry[]) => { menu.entries = entries; },
}));

import TagManager from '../../src/app/packages/components/asset-manager/TagManager';

const handlers = {
  onCreateTag: vi.fn(),
  onCreateCollection: vi.fn(),
  onUpdateTag: vi.fn(),
  onUpdateCollection: vi.fn(),
  onDeleteTag: vi.fn(async () => {}),
  onDeleteCollections: vi.fn(async () => true),
};

const reader = { id: 'reader' } as BookProvider;

function renderManager(initialTab: 'tokens' | 'books' = 'tokens'): void {
  render(
    <TagManager
      isOpen
      onClose={vi.fn()}
      tags={{
        tokens: [{ id: 'dragon', name: 'Dragon' }, { id: 'testtag', name: 'testTag' }, { id: 'beast', name: 'Beast' }],
        maps: [{ id: 'forest', name: 'Forest' }],
        books: [{ id: 'bestiary', name: 'Bestiary' }],
      }}
      initialTab={initialTab}
      collections={[{ id: 'default', name: 'Default' }, { id: 'default-2', name: 'Default 2' }]}
      {...handlers}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  bookProvider.set(reader);
  renderManager();
});

afterEach(() => bookProvider.clear());

const checkbox = (name: string): HTMLElement => screen.getByText(name).closest('.atlas-item-row')!.querySelector('input')!;
const deleteMenuEntry = (): Extract<ContextMenuEntry, { type: 'item' }> =>
  menu.entries.find((entry): entry is Extract<ContextMenuEntry, { type: 'item' }> => entry.type === 'item' && entry.icon === 'trash')!;

it('names its search field for what it searches', () => {
  expect(screen.getByRole('textbox', { name: 'Search or create tags' })).toBeTruthy();
  fireEvent.click(screen.getByText('Collections'));
  expect(screen.getByRole('textbox', { name: 'Search or create collections' })).toBeTruthy();
});

it('lists tags alphabetically, whatever order they were made in', () => {
  expect([...document.querySelectorAll('.atlas-item-name')].map((name) => name.textContent)).toEqual(['Beast', 'Dragon', 'testTag']);
});

it('deletes the selected tags by id', async () => {
  fireEvent.click(checkbox('Dragon'));
  fireEvent.click(checkbox('testTag'));
  fireEvent.click(screen.getByText('Delete selected'));

  await waitFor(() => expect(handlers.onDeleteTag.mock.calls).toEqual([['tokens', 'dragon'], ['tokens', 'testtag']]));
  expect(screen.queryByText('Delete selected')).toBeNull();
});

it('deletes a selected collection by id, never the one sharing its name', async () => {
  fireEvent.click(screen.getByText('Collections'));
  fireEvent.click(checkbox('Default 2'));
  fireEvent.click(screen.getByText('Delete selected'));

  await waitFor(() => expect(handlers.onDeleteCollections.mock.calls).toEqual([[[{ id: 'default-2', name: 'Default 2' }]]]));
});

it('clears the selection when switching tabs', () => {
  fireEvent.click(checkbox('Dragon'));
  fireEvent.click(screen.getByText('Collections'));

  expect(screen.queryByText('Delete selected')).toBeNull();
});

it('deletes the right-clicked row, not an earlier selection', async () => {
  fireEvent.click(checkbox('Dragon'));
  fireEvent.click(checkbox('testTag'));
  fireEvent.contextMenu(screen.getByText('Beast'));

  expect(deleteMenuEntry().label).toBe('Delete');
  act(() => deleteMenuEntry().onClick());
  await waitFor(() => expect(handlers.onDeleteTag.mock.calls).toEqual([['tokens', 'beast']]));
});

it('renames by id', () => {
  fireEvent.contextMenu(screen.getByText('Dragon'));
  act(() => (menu.entries[0] as Extract<ContextMenuEntry, { type: 'item' }>).onClick());
  const input = screen.getByDisplayValue('Dragon');
  fireEvent.change(input, { target: { value: 'Wyrm' } });
  fireEvent.keyDown(input, { key: 'Enter' });

  expect(handlers.onUpdateTag).toHaveBeenCalledWith('tokens', 'dragon', 'Wyrm');
});

it('keeps map, token and book tags on their own tabs, without shortcut hints', () => {
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Map tags', 'Token tags', 'Book tags', 'Collections']);
  expect(screen.getByRole('tab', { name: 'Token tags' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.queryByText('Forest')).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: 'Map tags' }));
  expect(screen.queryByText('Dragon')).toBeNull();
  const search = screen.getByPlaceholderText('Search or create tags…');
  fireEvent.change(search, { target: { value: 'Swamp' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(handlers.onCreateTag).toHaveBeenCalledWith('maps', 'Swamp');
});

it('shows book tags only while a book provider is registered, and leaves them for token tags when it goes', () => {
  fireEvent.click(screen.getByRole('tab', { name: 'Book tags' }));
  act(() => bookProvider.clear());
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Map tags', 'Token tags', 'Collections']);
  expect(screen.getByRole('tab', { name: 'Token tags' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByText('Dragon')).toBeTruthy();

  act(() => { bookProvider.set(reader); });
  expect(screen.getByRole('tab', { name: 'Book tags' })).toBeTruthy();
});

it('opens on token tags when asked for book tags with no book provider', () => {
  cleanup();
  bookProvider.clear();
  renderManager('books');
  expect(screen.queryByRole('tab', { name: 'Book tags' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'Token tags' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.queryByText('Bestiary')).toBeNull();
});

it('creates, renames and deletes book tags on their tab', async () => {
  fireEvent.click(screen.getByRole('tab', { name: 'Book tags' }));
  expect(screen.queryByText('Dragon')).toBeNull();
  const search = screen.getByPlaceholderText('Search or create tags…');
  fireEvent.change(search, { target: { value: 'Adventure' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(handlers.onCreateTag).toHaveBeenCalledWith('books', 'Adventure');

  fireEvent.contextMenu(screen.getByText('Bestiary'));
  act(() => (menu.entries[0] as Extract<ContextMenuEntry, { type: 'item' }>).onClick());
  const input = screen.getByDisplayValue('Bestiary');
  fireEvent.change(input, { target: { value: 'Monsters' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(handlers.onUpdateTag).toHaveBeenCalledWith('books', 'bestiary', 'Monsters');

  fireEvent.contextMenu(screen.getByText('Bestiary'));
  act(() => deleteMenuEntry().onClick());
  await waitFor(() => expect(handlers.onDeleteTag.mock.calls).toEqual([['books', 'bestiary']]));
});

it('ignores the old tab and select-all shortcuts', () => {
  fireEvent.keyDown(document, { key: '2', metaKey: true });
  fireEvent.keyDown(document, { key: 'a', metaKey: true });
  expect(screen.getByRole('tab', { name: 'Token tags' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.queryByText('Delete selected')).toBeNull();
});
