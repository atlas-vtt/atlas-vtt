import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { CampaignFiles } from '../../../src/app/campaigns/CampaignFiles';
import { CAMPAIGNS_FOLDER } from '../../../src/app/campaigns/campaignPaths';
import { CampaignBooks } from '../../../src/app/campaigns/players/CampaignBooks';
import { CampaignPlayers } from '../../../src/app/campaigns/players/CampaignPlayers';
import { BookShelf } from '../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../src/app/online/gm/book/bookStore.ts';
import { campaignBookSource } from '../../../src/app/online/gm/book/campaignBookSource.ts';
import { registerCharacterInventories } from '../../../src/app/plugin/characterInventories';
import { QuitTasks } from '../../helpers/obsidianQuit';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { Bus } from '../statblocks/notes/noteHarness';

const BOOKS = `${CAMPAIGNS_FOLDER}/Thaw/books.json`;
const PURSE = { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 7 }] };

describe('what a table changed a moment ago in a campaign that has no books file yet', () => {
  let vault: ReturnType<typeof createInMemoryApp>;
  let workspace: Bus;
  let cleanups: (() => void)[];

  beforeEach(async () => {
    vi.stubGlobal('window', globalThis);
    vault = createInMemoryApp({ files: { [`${CAMPAIGNS_FOLDER}/Thaw/campaign.json`]: JSON.stringify({ format: 1, id: 'c1', name: 'Thaw', createdAt: 1 }) } });
    workspace = new Bus();
    cleanups = [];
    Object.assign(vault.app.workspace, { on: workspace.on, offref: workspace.offref, trigger: workspace.trigger, onLayoutReady: () => undefined });
    await CampaignFiles.open(vault.app).load();
    await CampaignPlayers.open(vault.app).whenLoaded();
    registerCharacterInventories({ app: vault.app, register: (stop: () => void) => cleanups.push(stop), registerEvent: () => undefined } as unknown as Plugin, Promise.resolve());
    await CampaignBooks.forApp(vault.app)?.whenLoaded();
  });

  afterEach(() => {
    for (const stop of cleanups.reverse()) stop();
    CampaignPlayers.release(vault.app);
    CampaignFiles.release(vault.app);
    vi.unstubAllGlobals();
  });

  const table = (): BookShelf => new BookShelf(campaignBookSource(CampaignBooks.forApp(vault.app)!, 'c1'));
  const quit = async (): Promise<QuitTasks> => {
    const tasks = new QuitTasks();
    workspace.trigger('quit', tasks);
    await tasks.promise();
    return tasks;
  };

  it('is on disk before Obsidian quits, which waits only while something is unwritten', async () => {
    expect((await quit()).isEmpty()).toBe(true);
    table().keep('mira', PURSE);
    expect(vault.files.has(BOOKS)).toBe(false);
    await quit();
    expect(JSON.parse(vault.files.get(BOOKS)!)).toMatchObject({ books: { mira: { purse: PURSE.purse } } });
    expect((await quit()).isEmpty()).toBe(true);
  });

  it('is written when Atlas unloads', async () => {
    const books = CampaignBooks.forApp(vault.app)!;
    table().keep('mira', PURSE);
    for (const stop of cleanups.splice(0).reverse()) stop();
    await books.flush();
    expect(vault.files.has(BOOKS)).toBe(true);
  });
});
