// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { CollectionItemPool } from '../../src/app/loot/CollectionItemPool';
import type { LootDraw } from '../../src/app/loot/lootRoller';
import { AddItem } from '../../src/app/react/components/inventory/AddItem';
import { foundItems } from '../../src/app/react/components/inventory/useCollectionItems';
import { AssetService } from '../../src/app/services/AssetService';
import { COLLECTION_SETTINGS_CHANGED } from '../../src/app/services/assetEvents';
import type { CollectionSettings } from '../../src/app/types/collectionSettingsTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const NOTE = `# Gems

| d4 | Item | Type | Rarity | Price |
| --- | --- | --- | --- | --- |
| 1 | Ruby | Gem | Rare | 50 |
| 2 | Agate | Gem | Common | 5 |
| 3 | [[Weapons#Swords]] | | | |
| 4 | Gemcutter's loupe | Tool | | 12 |

# Rumours

| Rumour |
| --- |
| The mill is haunted |
`;
const SETTINGS: Record<string, CollectionSettings> = {
  Marsh: { lootCurrency: 'gold', randomTables: [{ path: 'Tables.md', table: 'Gems', index: 0, kind: 'items' }, { path: 'Tables.md', table: 'Rumours', index: 1, kind: 'text' }] },
  Desert: { randomTables: [{ path: 'Desert.md', index: 0, kind: 'items' }] },
  Empty: {},
};

const added = vi.fn<(draw: LootDraw, count: number) => void>();
const names = (): (string | null | undefined)[] => screen.getAllByRole('option').map((option) => option.querySelector('.atlas-inventory-add__name')?.textContent);
const field = (): HTMLElement => screen.getByRole('combobox');
const type = (value: string): void => void fireEvent.change(field(), { target: { value } });

function open(...collections: string[]): void {
  const { app } = createInMemoryApp({ files: { 'Tables.md': NOTE, 'Desert.md': '| Item |\n| --- |\n| Waterskin |\n' } });
  vi.spyOn(AssetService.getInstance(app), 'getCollectionSettings').mockImplementation((id) => SETTINGS[id] ?? {});
  render(<AddItem app={app} collections={collections} room={50} onAdd={added} />);
  fireEvent.focus(field());
}

describe('adding an item to an inventory', () => {
  beforeEach(() => added.mockClear());
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the items of the collection\'s item tables as soon as the field is used, of no other table and no other collection', async () => {
    open('Marsh');
    await screen.findByRole('option', { name: /Ruby/ });
    // The row that rolls on another table is no item.
    expect(names()).toEqual(['Agate', 'Gemcutter\'s loupe', 'Ruby']);
  });

  it('adds what was found with all its table says, and nothing at Enter before anything was asked for', async () => {
    open('Marsh');
    await screen.findByRole('option', { name: /Ruby/ });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(added).not.toHaveBeenCalled();
    type('rub');
    expect(names()).toEqual(['Ruby', 'Write “rub” by hand']);
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(added).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ruby', type: 'Gem', rarity: 'Rare', tone: 'rare', price: '50 gold' }), 1);
  });

  it('adds as many as were asked for, typed or stepped, and one of the next', async () => {
    open('Marsh');
    await screen.findByRole('option', { name: /Ruby/ });
    type('rub');
    const many = (): HTMLInputElement => screen.getByRole('textbox', { name: /Quantity/ });
    // Chosen with the pointer while the number is still being typed.
    act(() => many().focus());
    fireEvent.change(many(), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('option', { name: /Ruby/ }));
    expect(added).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Ruby' }), 12);
    expect(many().value).toBe('1');
    expect(document.activeElement).toBe(field());
    fireEvent.click(screen.getByRole('button', { name: /more/ }));
    act(() => many().focus());
    fireEvent.keyDown(many(), { key: 'Enter' });
    expect(added).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Ruby' }), 2);
  });

  it('asks for no more than there is room for, and for one where the number is none', async () => {
    open('Marsh');
    await screen.findByRole('option', { name: /Ruby/ });
    const many = screen.getByRole('textbox', { name: /Quantity/ }) as HTMLInputElement;
    act(() => many.focus());
    fireEvent.change(many, { target: { value: '500' } });
    fireEvent.click(screen.getByRole('option', { name: /Ruby/ }));
    expect(added).toHaveBeenLastCalledWith(expect.anything(), 50);
    fireEvent.change(many, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('option', { name: /Agate/ }));
    expect(added).toHaveBeenLastCalledWith(expect.anything(), 1);
  });

  it('goes to the last item from the field with the arrow up, and to the first with the arrow down', async () => {
    open('Marsh');
    await screen.findByRole('option', { name: /Ruby/ });
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('Ruby');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('Agate');
  });

  it('offers the items of all the collections it is given', async () => {
    open('Marsh', 'Desert');
    await screen.findByRole('option', { name: /Waterskin/ });
    expect(names()).toContain('Ruby');
  });

  it('says that a collection has no item tables, and still takes an item written by hand', async () => {
    open('Empty');
    expect(await screen.findByText('No item tables in this collection yet.')).toBeTruthy();
    type('Old key');
    expect(names()).toEqual(['Write “Old key” by hand']);
  });

  it('closes its list with Escape once the words are gone', async () => {
    open('Marsh');
    type('rub');
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect((field() as HTMLInputElement).value).toBe('');
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps items warm across close and reopen, and reflects table note and settings edits made while closed', async () => {
    const { app, files, emit } = createInMemoryApp({ files: { 'Tables.md': NOTE, 'Desert.md': '| Item |\n| --- |\n| Waterskin |\n' } });
    const handlers = new Set<() => void>();
    app.workspace.on = ((name: string, fn: () => void) => {
      if (name === COLLECTION_SETTINGS_CHANGED) handlers.add(fn);
      return fn;
    }) as typeof app.workspace.on;
    app.workspace.offref = ((ref: unknown) => handlers.delete(ref as () => void)) as typeof app.workspace.offref;
    const settings: Record<string, CollectionSettings> = { ...SETTINGS };
    vi.spyOn(AssetService.getInstance(app), 'getCollectionSettings').mockImplementation((id) => settings[id] ?? {});

    render(<AddItem app={app} collections={['Marsh']} onAdd={added} />);
    fireEvent.focus(field());
    await screen.findByRole('option', { name: /Ruby/ });

    // Close and reopen: items are already there synchronously without a loading state.
    fireEvent.blur(field());
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.focus(field());
    expect(names()).toEqual(['Agate', 'Gemcutter\'s loupe', 'Ruby']);
    expect(screen.queryByText('Loading…')).toBeNull();

    // Edit the table note while closed, then reopen.
    fireEvent.blur(field());
    files.set('Tables.md', NOTE.replace('Ruby', 'Sapphire'));
    emit('modify', new TFile('Tables.md'));
    await new Promise((resolve) => setTimeout(resolve, 350));
    fireEvent.focus(field());
    await waitFor(() => expect(names()).toEqual(['Agate', 'Gemcutter\'s loupe', 'Sapphire']));

    // Change collection settings while closed, then reopen.
    fireEvent.blur(field());
    settings.Marsh = { randomTables: [{ path: 'Desert.md', index: 0, kind: 'items' }] };
    for (const handler of handlers) handler();
    fireEvent.focus(field());
    await screen.findByRole('option', { name: /Waterskin/ });
    expect(names()).toEqual(['Waterskin']);

    CollectionItemPool.release(app);
  });
});

describe('the items words find', () => {
  const draw = (name: string, kind?: string): LootDraw => ({ id: name, notePath: '', source: [], properties: [], name, ...(kind !== undefined && { type: kind }) });
  const items = [draw('Gemcutter\'s loupe', 'Tool'), draw('Greater Health Potion', 'Consumable'), draw('Potion of Sleep', 'Consumable'), draw('Ruby', 'Gem')];
  const found = (query: string): string[] => foundItems(items, query).map(({ name }) => name);

  it('say every word in their name or kind, those that begin with them first', () => {
    expect(found('potion')).toEqual(['Potion of Sleep', 'Greater Health Potion']);
    expect(found('potion health')).toEqual(['Greater Health Potion']);
    expect(found('gem')).toEqual(['Gemcutter\'s loupe', 'Ruby']);
    expect(found('anvil')).toEqual([]);
    expect(found(' ')).toHaveLength(4);
  });

  it('caps results at 40 and preserves prefix before substring before kind ordering', () => {
    const many = Array.from({ length: 60 }, (_, index) => draw(`Item ${index}`, 'Ring'));
    many.push(draw('Ring of Mind', 'Artifact'), draw('Silver Ring', 'Jewelry'));
    const ranked = foundItems(many, 'ring').map(({ name }) => name);
    expect(ranked).toHaveLength(40);
    expect(ranked.slice(0, 3)).toEqual(['Ring of Mind', 'Silver Ring', 'Item 0']);
  });
});
