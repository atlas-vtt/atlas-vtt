// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignFiles } from '../../src/app/campaigns/CampaignFiles';
import { CAMPAIGNS_FOLDER } from '../../src/app/campaigns/campaignPaths';
import { editInventory, inventoryAt } from '../../src/app/campaigns/inventory/campaignInventories';
import { CampaignBooks } from '../../src/app/campaigns/players/CampaignBooks';
import type { BookItem } from '../../src/app/online/protocol/index';
import { InventoryPanel } from '../../src/app/react/components/inventory/InventoryPanel';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const id = (count: number): string => count.toString(16).padStart(24, '0');
const item = (count: number, name: string, more: Partial<BookItem> = {}): BookItem => ({ id: id(count), name, type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: count, ...more });
const PLACE = { campaignId: 'c1', key: 'mira' };
const ITEMS = [item(1, 'Axe', { type: 'Weapon', description: 'Hums at night.' }), item(2, 'Ration'), item(3, 'Ration'), item(4, 'Rope', { properties: [{ label: 'Weight', value: '10 lb.' }] })];

let vault: ReturnType<typeof createInMemoryApp>;
const held = (): string[] => inventoryAt(vault.app, PLACE).items.map(({ name }) => name);
const row = (name: string): HTMLElement => screen.getByRole('button', { name }).closest('tr')!;

describe('an inventory as the GM keeps it', () => {
  beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    vault = createInMemoryApp({
      files: {
        [`${CAMPAIGNS_FOLDER}/Thaw/campaign.json`]: JSON.stringify({ format: 1, id: 'c1', name: 'Thaw', createdAt: 1 }),
        [`${CAMPAIGNS_FOLDER}/Thaw/books.json`]: JSON.stringify({ format: 1, campaignId: 'c1', books: { mira: { items: ITEMS, notes: [], pins: [], purse: [{ name: 'Gold', amount: 3 }], slots: { hidden: [], own: [] }, equipped: [{ slot: 'main-hand', item: id(1) }] } } }),
      },
    });
    await CampaignFiles.open(vault.app).load();
    await CampaignBooks.open(vault.app).whenLoaded();
    render(<InventoryPanel app={vault.app} place={PLACE} others={[]} />);
  });

  afterEach(() => {
    cleanup();
    CampaignBooks.release(vault.app);
    CampaignFiles.release(vault.app);
    vi.unstubAllGlobals();
  });

  it('shows what is worn by slot, copies counted together, and an item\'s text once its row is pressed', () => {
    expect(within(screen.getByRole('table', { name: 'Worn' })).getByText('Main hand')).toBeTruthy();
    expect((within(row('Ration')).getByRole('textbox') as HTMLInputElement).value).toBe('2');
    expect(within(row('Rope')).getByText('10 lb.')).toBeTruthy();
    expect(screen.queryByText('Hums at night.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Axe' }));
    expect(screen.getByText('Hums at night.')).toBeTruthy();
  });

  it('changes how many there are, stepped or typed, never below one', () => {
    fireEvent.click(within(row('Ration')).getByRole('button', { name: 'One Ration more' }));
    expect(held().filter((name) => name === 'Ration')).toHaveLength(3);
    const field = within(row('Ration')).getByRole('textbox');
    fireEvent.change(field, { target: { value: '0' } });
    fireEvent.blur(field);
    expect(held().filter((name) => name === 'Ration')).toHaveLength(1);
    expect(within(row('Ration')).getByRole('button', { name: 'One Ration fewer' }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps the purse as it is typed, and an amount that is being typed is not lost to a change from the table', () => {
    const gold = screen.getByRole('textbox', { name: 'Amount of Gold' }) as HTMLInputElement;
    act(() => gold.focus());
    fireEvent.change(gold, { target: { value: '50' } });
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Lamp')] })));
    expect(gold.value).toBe('50');
    act(() => gold.blur());
    expect(inventoryAt(vault.app, PLACE).purse).toEqual([{ name: 'Gold', amount: 50 }]);
    expect(screen.getByRole('button', { name: 'Lamp' })).toBeTruthy();
  });

  it('adds an item written by hand with what the GM says of it', async () => {
    fireEvent.focus(screen.getByRole('combobox'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Torn letter' } });
    fireEvent.click(await screen.findByRole('option', { name: /Torn letter/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Value' }), { target: { value: '1 silver' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(inventoryAt(vault.app, PLACE).items.at(-1)).toMatchObject({ name: 'Torn letter', price: '1 silver', type: null });
  });
});
