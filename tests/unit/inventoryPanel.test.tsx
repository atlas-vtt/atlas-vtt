// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignFiles } from '../../src/app/campaigns/CampaignFiles';
import { CAMPAIGNS_FOLDER } from '../../src/app/campaigns/campaignPaths';
import { editInventory, inventoryAt } from '../../src/app/campaigns/inventory/campaignInventories';
import { CampaignBooks } from '../../src/app/campaigns/players/CampaignBooks';
import { CampaignPlayers } from '../../src/app/campaigns/players/CampaignPlayers';
import { DEFAULT_SLOTS, MAX_BOOK_ITEMS, type BookItem } from '../../src/app/online/protocol/index';
import { InventoryPanel } from '../../src/app/react/components/inventory/InventoryPanel';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const id = (count: number): string => count.toString(16).padStart(24, '0');
const item = (count: number, name: string, more: Partial<BookItem> = {}): BookItem => ({ id: id(count), name, type: null, rarity: null, tone: null, price: null, description: null, properties: [], at: count, ...more });
const PLACE = { campaignId: 'c1', key: 'mira' };
const PARTY = { campaignId: 'c1', key: 'party:inventory' };
const ITEMS = [item(1, 'Axe', { type: 'Weapon', description: 'Hums at night.' }), item(2, 'Ration'), item(3, 'Ration'), item(4, 'Rope', { properties: [{ label: 'Weight', value: '10 lb.' }] })];

let vault: ReturnType<typeof createInMemoryApp>;
const held = (): string[] => inventoryAt(vault.app, PLACE).items.map(({ name }) => name);
/** Opens the menu of a button and chooses from it. */
const choose = (button: string, choice: string | RegExp): void => {
  fireEvent.keyDown(screen.getByRole('button', { name: button }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: choice }));
};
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
    render(<InventoryPanel app={vault.app} inventory={{ place: PLACE, name: 'Mira', collections: [] }} others={[{ place: PARTY, name: 'Party', collections: [] }]} />);
  });

  afterEach(() => {
    cleanup();
    // Notices leave over a while.
    document.body.replaceChildren();
    CampaignBooks.release(vault.app);
    CampaignFiles.release(vault.app);
    vi.unstubAllGlobals();
  });

  it('shows what is worn by slot, copies counted together, and an item\'s text once its row is pressed', () => {
    expect(within(screen.getByRole('region', { name: 'Worn' })).getByRole('button', { name: 'Axe Main hand' })).toBeTruthy();
    expect(within(row('Axe')).getByText('Main hand · Weapon')).toBeTruthy();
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

  it('leaves the purse alone where nothing was typed, whatever came or went while a field had the focus', () => {
    const gold = screen.getByRole('textbox', { name: 'Amount of Gold' }) as HTMLInputElement;
    act(() => gold.focus());
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, purse: [{ name: 'Gold', amount: 1 }] })));
    expect(gold.value).toBe('1');
    act(() => gold.blur());
    expect(inventoryAt(vault.app, PLACE).purse).toEqual([{ name: 'Gold', amount: 1 }]);
  });

  it('adds what was typed to coins that came meanwhile, and keeps no fraction as another number', () => {
    const gold = screen.getByRole('textbox', { name: 'Amount of Gold' }) as HTMLInputElement;
    act(() => gold.focus());
    fireEvent.change(gold, { target: { value: '1.5' } });
    act(() => gold.blur());
    expect(gold.getAttribute('aria-invalid')).toBe('true');
    expect(inventoryAt(vault.app, PLACE).purse).toEqual([{ name: 'Gold', amount: 3 }]);
    act(() => gold.focus());
    fireEvent.change(gold, { target: { value: '5' } });
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, purse: [{ name: 'Gold', amount: 23 }] })));
    act(() => gold.blur());
    expect(inventoryAt(vault.app, PLACE).purse).toEqual([{ name: 'Gold', amount: 25 }]);
    expect(gold.value).toBe('25');
  });

  it('keeps an amount without a name until it has one, and an item\'s number typed as a fraction is not another number', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add coin' }));
    const amount = screen.getByRole('textbox', { name: 'Amount of Coin' }) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: '8' } });
    fireEvent.blur(amount);
    expect(inventoryAt(vault.app, PLACE).purse).toHaveLength(1);
    const name = screen.getAllByRole('textbox', { name: 'Name of the coin' })[1]!;
    fireEvent.change(name, { target: { value: 'Pearls' } });
    fireEvent.blur(name);
    expect(inventoryAt(vault.app, PLACE).purse).toEqual([{ name: 'Gold', amount: 3 }, { name: 'Pearls', amount: 8 }]);
    const field = within(row('Ration')).getByRole('textbox');
    fireEvent.change(field, { target: { value: '1.5' } });
    fireEvent.blur(field);
    expect(held().filter((item) => item === 'Ration')).toHaveLength(2);
  });

  it('counts a typed number from what the field showed, not from what was taken meanwhile', () => {
    const field = within(row('Ration')).getByRole('textbox');
    fireEvent.change(field, { target: { value: '5' } });
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: book.items.filter((held) => held.id !== id(3)) })));
    fireEvent.blur(within(row('Ration')).getByRole('textbox'));
    expect(held().filter((name) => name === 'Ration')).toHaveLength(4);
  });

  const worn = (): unknown => inventoryAt(vault.app, PLACE).equipped;

  it('puts an item into a slot, from the slot or from the item, and takes it off again', () => {
    choose('Head', /Rope/);
    expect(worn()).toEqual([{ slot: 'main-hand', item: id(1) }, { slot: 'head', item: id(4) }]);
    fireEvent.click(screen.getByRole('button', { name: 'Take off Rope' }));
    expect(worn()).toEqual([{ slot: 'main-hand', item: id(1) }]);
    // What lay in the slot is carried again.
    choose('Equip Rope', /Main hand/);
    expect(worn()).toEqual([{ slot: 'main-hand', item: id(4) }]);
    choose('Rope Main hand', 'Take off Rope');
    expect(worn()).toEqual([]);
  });

  it('wears one of several copies, and goes on counting the others', () => {
    choose('Belt', /Ration/);
    expect(screen.getAllByRole('button', { name: 'Ration' })).toHaveLength(2);
    expect((screen.getByRole('textbox', { name: 'Quantity of Ration' }) as HTMLInputElement).value).toBe('1');
  });

  it('offers a slot what looks made for it first', () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Off hand' }), { key: 'Enter' });
    expect(screen.getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Ration', 'Rope']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Wooden shield')] })));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Off hand' }), { key: 'Enter' });
    expect(screen.getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Wooden shield', 'Ration', 'Rope']);
  });

  /** The items the list shows, in its order. */
  const listed = (): (string | null)[] => screen.getAllByRole('row').slice(1).map((line) => line.querySelector('[aria-expanded][aria-label]')?.getAttribute('aria-label') ?? null);

  const press = (key: string): void => void fireEvent.keyDown(document.activeElement!, { key });

  it('equips what was chosen, whatever a player adds while the menu is open', () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Head' }), { key: 'Enter' });
    const ration = screen.getByRole('menuitem', { name: /Ration/ });
    act(() => ration.focus());
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Lamp')] })));
    press('Enter');
    expect(worn()).toContainEqual({ slot: 'head', item: id(2) });
  });

  it('keeps the keyboard on an item that is put on and taken off', () => {
    choose('Equip Rope', 'Head');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Take off Rope' }));
    fireEvent.click(screen.getByRole('button', { name: 'Take off Rope' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Equip Rope' }));
  });

  it('keeps the keyboard on the copies an item taken off joins', () => {
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, equipped: [{ slot: 'head', item: id(3) }] })));
    fireEvent.click(screen.getByRole('button', { name: 'Take off Ration' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Equip Ration' }));
  });

  it('puts on, and moves, a copy that is still carried where the player wore or used one while the menu was open', () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Belt' }), { key: 'Enter' });
    const ration = screen.getByRole('menuitem', { name: /Ration/ });
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, equipped: [{ slot: 'head', item: id(2) }] })));
    fireEvent.click(ration);
    expect(worn()).toEqual([{ slot: 'head', item: id(2) }, { slot: 'belt', item: id(3) }]);
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, equipped: [], items: [...book.items, item(9, 'Ration'), item(10, 'Ration')] })));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Ration to Party' }), { key: 'Enter' });
    const one = screen.getByRole('menuitem', { name: 'One' });
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: book.items.filter((held) => held.id !== id(10)), equipped: [{ slot: 'head', item: id(9) }] })));
    fireEvent.click(one);
    expect(held().filter((name) => name === 'Ration')).toHaveLength(2);
    expect(worn()).toEqual([{ slot: 'head', item: id(9) }]);
  });

  it('leaves another slot as it is where the player changed one of two rings alike for the other', () => {
    const rings = [item(20, 'Ring'), item(21, 'Ring')];
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: rings, equipped: [{ slot: 'ring-1', item: id(20) }] })));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Ring II' }), { key: 'Enter' });
    const ring = screen.getByRole('menuitem', { name: 'Ring' });
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, equipped: [{ slot: 'ring-1', item: id(21) }] })));
    fireEvent.click(ring);
    expect(worn()).toEqual([{ slot: 'ring-1', item: id(21) }, { slot: 'ring-2', item: id(20) }]);
  });

  it('leaves a stack open when one of it goes', () => {
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Ration')] })));
    fireEvent.click(screen.getByRole('button', { name: 'Ration' }));
    choose('Move Ration to Party', 'One');
    expect(screen.getByRole('button', { name: 'Ration' }).getAttribute('aria-expanded')).toBe('true');
  });

  describe('the card of an item', () => {
    const card = (): string | null => screen.queryByRole('dialog')?.getAttribute('aria-label') ?? null;
    /** A press as a pointer makes it. */
    const click = (element: Element): void => {
      fireEvent.pointerDown(element);
      fireEvent.click(element, { detail: 1 });
    };
    const value = (name: string): Element => row(name).querySelector('.atlas-inventory-item__value')!;

    it('opens wherever the item\'s line is pressed, one at a time, and closes with a second press', () => {
      click(value('Axe'));
      expect(card()).toBe('Axe');
      click(value('Rope'));
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(card()).toBe('Rope');
      click(screen.getByRole('button', { name: 'Rope' }));
      expect(card()).toBeNull();
    });

    it('stays while it is pressed itself, and goes with a press elsewhere', () => {
      click(value('Axe'));
      click(screen.getByRole('dialog').querySelector('h3')!);
      expect(card()).toBe('Axe');
      fireEvent.pointerDown(document.body);
      expect(card()).toBeNull();
    });

    it('leaves the line\'s own controls their press, and gives way to them', () => {
      click(within(row('Ration')).getByRole('button', { name: 'One Ration more' }));
      expect(card()).toBeNull();
      click(value('Ration'));
      click(within(row('Ration')).getByRole('button', { name: 'One Ration more' }));
      expect(card()).toBeNull();
    });

    it('says what the item says, its value last', () => {
      act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [item(9, 'Lamp', { type: 'Gear', rarity: 'Rare', price: '5 gold', description: 'Burns **bright**.', properties: [{ label: 'Weight', value: '2 lb' }] }), item(10, 'Dust')] })));
      click(value('Lamp'));
      expect(screen.getByRole('dialog').textContent).toBe('LampGearRareBurns bright.Weight2 lbValue5 gold');
      click(value('Dust'));
      expect(screen.getByRole('dialog').textContent).toBe('DustNo description.');
    });

    it('takes the focus from a key alone, and gives it back with Escape, which gives a pointer\'s line none', () => {
      const name = screen.getByRole('button', { name: 'Axe' });
      name.focus();
      fireEvent.click(name, { detail: 0 });
      expect(document.activeElement).toBe(screen.getByRole('dialog'));
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(card()).toBeNull();
      expect(document.activeElement).toBe(name);
      click(name);
      expect(document.activeElement).toBe(name);
      name.blur();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(card()).toBeNull();
      expect(document.activeElement).toBe(document.body);
    });
  });

  it('offers no slots where the player hid all of them', () => {
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, equipped: [], slots: { hidden: [...DEFAULT_SLOTS], own: [] } })));
    expect(screen.getByRole('button', { name: 'Equip Rope' }).hasAttribute('disabled')).toBe(true);
  });

  it('shows everything again once a kind is the only one left', () => {
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Lamp', { type: 'Gear' })] })));
    fireEvent.click(screen.getByRole('button', { name: 'Weapon 1' }));
    expect(listed()).toEqual(['Axe']);
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: book.items.filter(({ name }) => name !== 'Lamp') })));
    expect(listed()).toEqual(['Axe', 'Ration', 'Rope']);
    // Nor is it chosen again once there is another kind.
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Lamp', { type: 'Gear' })] })));
    expect(listed()).toEqual(['Axe', 'Lamp', 'Ration', 'Rope']);
  });

  it('moves one of a stack, and leaves the rest', () => {
    choose('Move Ration to Party', 'One');
    expect(held().filter((name) => name === 'Ration')).toHaveLength(1);
    expect(inventoryAt(vault.app, PARTY).items.map(({ name }) => name)).toEqual(['Ration']);
  });

  it('finds items by what they say, and shows those of one kind', () => {
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Lamp', { type: 'Gear' })] })));
    expect(listed()).toEqual(['Axe', 'Lamp', 'Ration', 'Rope']);
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'NIGHT' } });
    expect(listed()).toEqual(['Axe']);
    expect(screen.getByRole('button', { name: 'Gear 0' })).toBeTruthy();
    fireEvent.change(search, { target: { value: 'nowhere' } });
    expect(screen.getByText('Nothing found.')).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gear 1' }));
    expect(listed()).toEqual(['Lamp']);
    // The last of the kind goes, and with it what held the others back.
    fireEvent.click(screen.getByRole('button', { name: 'Remove Lamp' }));
    expect(listed()).toEqual(['Axe', 'Ration', 'Rope']);
  });

  it('orders by rarity, the rarest first and what has none last', () => {
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, item(9, 'Dust', { rarity: 'Common' }), item(10, 'Star', { rarity: 'Legendary' })] })));
    fireEvent.click(screen.getByRole('button', { name: 'Rarity' }));
    expect(listed()).toEqual(['Star', 'Dust', 'Axe', 'Ration', 'Rope']);
  });

  /** Takes the axe out, and answers the link that brings it back. */
  const removeAxe = (): HTMLElement => {
    fireEvent.click(screen.getByRole('button', { name: 'Remove Axe' }));
    expect(held()).not.toContain('Axe');
    return screen.getByText('Undo');
  };

  it('brings a removed item back into its slot, once however often Undo is pressed', () => {
    const undo = removeAxe();
    fireEvent.click(undo);
    fireEvent.click(undo);
    expect(held().filter((name) => name === 'Axe')).toHaveLength(1);
    expect(inventoryAt(vault.app, PLACE).equipped).toEqual([{ slot: 'main-hand', item: id(1) }]);
  });

  it('brings back nothing that came back by itself, as with another device\'s file', () => {
    const undo = removeAxe();
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, ITEMS[0]!] })));
    fireEvent.click(undo);
    expect(held().filter((name) => name === 'Axe')).toHaveLength(1);
  });

  it('leaves a removed item that came back by itself where it is worn now', () => {
    const undo = removeAxe();
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, ITEMS[0]!], equipped: [{ slot: 'off-hand', item: id(1) }] })));
    fireEvent.click(undo);
    expect(inventoryAt(vault.app, PLACE).equipped).toEqual([{ slot: 'off-hand', item: id(1) }]);
    expect(screen.queryByText('This inventory holds no more.')).toBeNull();
  });

  it('moves as many of a stack as the other inventory has room for, and says how many had none', () => {
    act(() => void editInventory(vault.app, PARTY, (book) => ({ ...book, items: Array.from({ length: MAX_BOOK_ITEMS - 1 }, (_, index) => item(100 + index, 'Stone')) })));
    choose('Move Ration to Party', 'All 2');
    expect(held().filter((name) => name === 'Ration')).toHaveLength(1);
    expect(inventoryAt(vault.app, PARTY).items).toHaveLength(MAX_BOOK_ITEMS);
    expect(screen.getByText('Ration given to Party. There was no room for 1 more.')).toBeTruthy();
  });

  it('pushes nothing out for a removed item that has no room any more, and offers it again', () => {
    const undo = removeAxe();
    const filled = Array.from({ length: MAX_BOOK_ITEMS }, (_, index) => item(100 + index, `Stone ${index}`));
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: filled, equipped: [{ slot: 'head', item: id(100) }] })));
    fireEvent.click(undo);
    // Pressed again while its notice leaves, it does nothing: one new offer stands beside it.
    fireEvent.click(undo);
    expect(screen.getAllByText('Undo').filter((link) => link !== undo)).toHaveLength(1);
    expect(inventoryAt(vault.app, PLACE)).toMatchObject({ items: filled, equipped: [{ slot: 'head', item: id(100) }] });
    expect(screen.getByText('This inventory holds no more.')).toBeTruthy();
    act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: filled.slice(0, 5) })));
    fireEvent.click(screen.getAllByText('Undo').at(-1)!);
    expect(held().at(-1)).toBe('Axe');
  });

  describe('of what a player wrote', () => {
    const ANA = 'anaanaanaanaanaanaan';
    const letter = { ...item(20, 'Letter', { description: '<b>Dear</b> ![x](https://x.example/y.png)' }), by: ANA };
    const open = (name: string): void => void fireEvent.click(screen.getByRole('button', { name }));

    beforeEach(async () => {
      await CampaignPlayers.open(vault.app).whenLoaded();
      act(() => void editInventory(vault.app, PLACE, (book) => ({ ...book, items: [...book.items, letter] })));
    });
    afterEach(() => CampaignPlayers.release(vault.app));

    it('says so in the opened item alone, by the player\'s name while the campaign has them, and draws nothing of the words but words', () => {
      expect(screen.queryByText(/Added by/)).toBeNull();
      open('Letter');
      expect(screen.getByText('Added by a player')).toBeTruthy();
      expect(document.querySelector('.atlas-inventory b, .atlas-inventory img, .atlas-inventory-card b, .atlas-inventory-card img')).toBeNull();
      open('Letter');
      CampaignPlayers.forApp(vault.app)!.change('c1', (roster) => ({ ...roster, players: { [ANA]: { name: 'Ana', code: '111111', characters: [], addedAt: 1 } } }));
      open('Letter');
      expect(screen.getByText('Added by Ana')).toBeTruthy();
      open('Rope');
      expect(screen.getAllByText(/Added by/)).toHaveLength(1);
    });

    it('says so of no copy the GM makes, and goes on saying it of one brought back and in the inventory it is moved to', () => {
      const marks = (place: typeof PLACE): unknown[] => inventoryAt(vault.app, place).items.filter(({ name }) => name === 'Letter').map(({ by }) => by);
      fireEvent.click(within(row('Letter')).getByRole('button', { name: 'One Letter more' }));
      expect(marks(PLACE)).toEqual([ANA, undefined]);
      fireEvent.click(screen.getByRole('button', { name: 'Remove Letter' }));
      expect(marks(PLACE)).toEqual([]);
      fireEvent.click(screen.getByText('Undo'));
      expect(marks(PLACE)).toEqual([ANA, undefined]);
      choose('Move Letter to Party', 'All 2');
      expect([marks(PLACE), marks(PARTY)]).toEqual([[], [ANA, undefined]]);
    });
  });

  it('keeps its list of finds in place while the GM types, and starts at the first find with every letter', async () => {
    const field = screen.getByRole('combobox');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'Tor' } });
    const list = await screen.findByRole('listbox');
    const byHand = screen.getByRole('option', { name: /by hand/ });
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(byHand.getAttribute('aria-selected')).toBe('true');
    fireEvent.change(field, { target: { value: 'Torn' } });
    expect(screen.getByRole('listbox')).toBe(list);
    expect(screen.getByRole('option', { name: 'Write “Torn” by hand' })).toBe(byHand);
    expect(screen.getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true');
  });

  it('adds an item written by hand with what the GM says of it, and shows it whatever was searched for', async () => {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'axe' } });
    fireEvent.focus(screen.getByRole('combobox'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Torn letter' } });
    fireEvent.click(await screen.findByRole('option', { name: /Torn letter/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Value' }), { target: { value: '1 silver' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Quantity of Torn letter' }), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(held().filter((name) => name === 'Torn letter')).toHaveLength(3);
    expect(inventoryAt(vault.app, PLACE).items.at(-1)).toMatchObject({ name: 'Torn letter', price: '1 silver', type: null });
    expect(screen.getByRole('button', { name: 'Torn letter' })).toBeTruthy();
  });
});
