import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignFiles } from '../../../src/app/campaigns/CampaignFiles';
import { CAMPAIGNS_FOLDER } from '../../../src/app/campaigns/campaignPaths';
import { addToInventory, inventoryAt, moveBetweenInventories, onInventoryChange } from '../../../src/app/campaigns/inventory/campaignInventories';
import { CampaignRecipients } from '../../../src/app/campaigns/inventory/campaignRecipients';
import { ownersOfNote } from '../../../src/app/campaigns/inventory/inventoryOwners';
import { CampaignBooks } from '../../../src/app/campaigns/players/CampaignBooks';
import { CampaignPlayers } from '../../../src/app/campaigns/players/CampaignPlayers';
import { giveLoot, lootRecipients, setCampaignRecipientSource, setLootRecipientSource } from '../../../src/app/loot/lootRecipients';
import type { LootDraw } from '../../../src/app/loot/lootRoller';
import { BookShelf } from '../../../src/app/online/gm/book/BookShelf.ts';
import { campaignBookSource } from '../../../src/app/online/gm/book/campaignBookSource.ts';
import { PARTY_BOOK } from '../../../src/app/online/gm/book/partyMoves.ts';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const ANA = 'anaanaanaanaanaanaan';
const BEN = 'benbenbenbenbenbenbe';
const ROPE: LootDraw = { id: 'draw', notePath: 'Loot/Rope.md', name: 'Rope', source: [], properties: [] };
const folder = (name: string): string => `${CAMPAIGNS_FOLDER}/${name}`;
const text = (value: unknown): string => `${JSON.stringify(value)}\n`;

const token = (id: string, name: string, statblockPath?: string): TokenAsset => ({ id, name, type: 'token', imagePath: `${id}.webp`, collection: 'Default', createdAt: 1, modifiedAt: 1, playerCharacter: true, ...(statblockPath && { statblockPath }) });

let vault: ReturnType<typeof createInMemoryApp>;

/** A vault with campaigns by name, each with its players' characters, and no table running. */
async function open(campaigns: Record<string, Record<string, { name: string; code: string; characters: string[] }>>): Promise<typeof vault.app> {
  vault = createInMemoryApp({
    files: Object.fromEntries(Object.entries(campaigns).flatMap(([name, players], index) => [
      [`${folder(name)}/campaign.json`, text({ format: 1, id: `c-${name}`, name, createdAt: 1, lastPlayed: 100 - index })],
      [`${folder(name)}/players.json`, text({ format: 1, campaignId: `c-${name}`, players })],
    ])),
  });
  vi.spyOn(AssetService.getInstance(vault.app), 'loadedTokenAssets').mockReturnValue([token('mira', 'Mira', 'Mira.md'), token('durn', 'Durn'), token('goblin', 'Goblin', 'Goblin.md')]);
  await CampaignFiles.open(vault.app).load();
  await CampaignPlayers.open(vault.app).whenLoaded();
  await CampaignBooks.open(vault.app).whenLoaded();
  return vault.app;
}

const booksOnDisk = (name: string): Record<string, { items: { name: string }[] }> => (JSON.parse(vault.files.get(`${folder(name)}/books.json`) ?? '{"books":{}}') as { books: Record<string, { items: { name: string }[] }> }).books;

afterEach(() => {
  setCampaignRecipientSource(null);
  setLootRecipientSource(null);
  CampaignBooks.release(vault.app);
  CampaignPlayers.release(vault.app);
  CampaignFiles.release(vault.app);
  vi.restoreAllMocks();
});

describe('the inventories of a campaign without a running table', () => {
  it('belong to the notes of the characters its players own, and to no other note', async () => {
    const app = await open({ Thaw: { [ANA]: { name: 'Ana', code: '111111', characters: ['mira', 'gone'] } } });
    expect(ownersOfNote(app, 'Mira.md')).toMatchObject([{ campaignId: 'c-Thaw', characterId: 'mira', characterName: 'Mira', playerName: 'Ana' }]);
    expect(ownersOfNote(app, 'Goblin.md')).toEqual([]);
  });

  it('hands starting gear to players and the party before the first session, onto the disk', async () => {
    const app = await open({ Thaw: { [ANA]: { name: 'Ana', code: '111111', characters: ['mira'] }, [BEN]: { name: 'Ben', code: '222222', characters: ['durn'] } } });
    setCampaignRecipientSource(new CampaignRecipients(app));
    expect(lootRecipients().map(({ name, character, party, campaign }) => [party ? 'party' : name, character, campaign])).toEqual([['party', null, undefined], ['Ana', 'Mira', undefined], ['Ben', 'Durn', undefined]]);
    expect(giveLoot(lootRecipients()[2]!.id, ROPE, 3)).toBe(3);
    expect(giveLoot(lootRecipients()[0]!.id, ROPE)).toBe(1);
    await CampaignBooks.forApp(app)?.flush();
    expect(booksOnDisk('Thaw').durn?.items.map(({ name }) => name)).toEqual(['Rope', 'Rope', 'Rope']);
    expect(booksOnDisk('Thaw')[PARTY_BOOK]?.items).toHaveLength(1);
  });

  it('names the campaign of each where several have players, and steps back while a table runs', async () => {
    const app = await open({ Thaw: { [ANA]: { name: 'Ana', code: '111111', characters: ['mira'] } }, Ember: { [BEN]: { name: 'Ben', code: '222222', characters: ['durn'] } } });
    setCampaignRecipientSource(new CampaignRecipients(app));
    expect(lootRecipients().map(({ campaign }) => campaign)).toEqual(['Thaw', 'Thaw', 'Ember', 'Ember']);
    setLootRecipientSource({ recipients: () => [], give: () => false, subscribe: () => () => undefined });
    expect(lootRecipients()).toEqual([]);
    setLootRecipientSource(null);
    expect(lootRecipients()).toHaveLength(4);
  });
});

describe('a move between two inventories', () => {
  it('is none into the inventory the item is in, or into another campaign\'s', async () => {
    const app = await open({ Thaw: { [ANA]: { name: 'Ana', code: '111111', characters: ['mira'] } }, Ember: { [BEN]: { name: 'Ben', code: '222222', characters: ['durn'] } } });
    const mira = { campaignId: 'c-Thaw', key: 'mira' };
    addToInventory(app, mira, ROPE);
    const ids = inventoryAt(app, mira).items.map(({ id }) => id);
    expect(moveBetweenInventories(app, mira, mira, ids)).toBe(false);
    expect(moveBetweenInventories(app, mira, { campaignId: 'c-Ember', key: 'durn' }, ids)).toBe(false);
    expect(inventoryAt(app, mira).items.map(({ id }) => id)).toEqual(ids);
  });
});

describe('the inventories of a campaign whose table runs', () => {
  it('are the same books the table keeps: neither side writes over what the other has just changed', async () => {
    const app = await open({ Thaw: { [ANA]: { name: 'Ana', code: '111111', characters: ['mira'] } } });
    const shelf = new BookShelf(campaignBookSource(CampaignBooks.forApp(app)!, 'c-Thaw'));
    const mira = { campaignId: 'c-Thaw', key: 'mira' };
    const party = { campaignId: 'c-Thaw', key: PARTY_BOOK };
    const heard = vi.fn();
    const stop = onInventoryChange(app, 'c-Thaw', heard);
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('Worker', undefined);
    addToInventory(app, mira, ROPE);
    shelf.keep('mira', { ...shelf.of('mira'), purse: [{ name: 'Gold', amount: 7 }] });
    expect(heard).toHaveBeenCalled();
    addToInventory(app, mira, { ...ROPE, name: 'Lamp' });
    expect(inventoryAt(app, mira)).toMatchObject({ purse: [{ name: 'Gold', amount: 7 }], items: [{ name: 'Rope' }, { name: 'Lamp' }] });
    expect(moveBetweenInventories(app, mira, party, [inventoryAt(app, mira).items[0]!.id])).toBe(true);
    expect(shelf.of(PARTY_BOOK).items.map(({ name }) => name)).toEqual(['Rope']);
    await CampaignBooks.forApp(app)?.flush();
    expect(booksOnDisk('Thaw').mira?.items.map(({ name }) => name)).toEqual(['Lamp']);
    stop();
    vi.unstubAllGlobals();
  });
});
