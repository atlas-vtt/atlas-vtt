import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignBooks } from '../../../../src/app/campaigns/players/CampaignBooks';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { campaignBookSource } from '../../../../src/app/online/gm/book/campaignBookSource.ts';
import { ownBookOf } from '../../../../src/app/online/gm/book/playerWritings.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { WAITING_AGAIN_MS } from '../../../../src/app/online/gm/book/waiting/WaitingEdits.ts';
import { lastWriteOf } from '../../../../src/app/online/protocol/index.ts';
import { CAMPAIGN, CAMPAIGN_FOLDER, partyDevice, type PartyDevice } from '../../../helpers/partyDevice';
import { requests } from '../../../mocks/obsidian';
import { BEN, MIRA, openTable, writable, type OpenTable } from './bookTableHarness.ts';
import { workspace } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';
import { BEN_DEVICE, BEN_ID, BEN_WRITES, filedAtStart, HEROES, MIRA_BOOK, OWNERS, PLAYERS } from './waitingHarness.ts';
import { WaitingRelay } from './waitingRelay.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null { return null; }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const BOOKS = `${CAMPAIGN_FOLDER}/books.json`;

describe('what the vault holds before the GM settles a waiting edit', () => {
  let relay: WaitingRelay;
  let device: PartyDevice;
  let books: CampaignBooks;
  let table: OpenTable | undefined;

  async function load(files?: Record<string, string>): Promise<void> {
    device = partyDevice(files);
    await device.ready;
    books = CampaignBooks.open(device.vault.app);
    await books.load();
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    relay = new WaitingRelay();
    requests.answer = async (request) => relay.answer(request) ?? { status: 204, json: null };
    workspace.leaves = [];
    workspace.presented = null;
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
    await load();
  });

  function close(): void {
    table?.online.stop();
    table?.online.stop();
    table = undefined;
    CampaignBooks.release(device.vault.app);
    device.release();
  }

  afterEach(() => {
    close();
    requests.answer = null;
    setQuestGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function open(): Promise<OpenTable> {
    table = await openTable(new BookShelf(campaignBookSource(books, CAMPAIGN)), PLAYERS.slice(0, 1), OWNERS, PLAYERS, HEROES);
    writable(table.tab);
    return table;
  }

  it('takes coins for a token kept in memory at a table with no campaign source', async () => {
    const shelf = new BookShelf();
    relay.put(BEN, [{ id: 1, edit: { t: 'book-purse', purse: [{ name: 'Gold', amount: 25 }], by: BEN_DEVICE, n: 1 } }]);
    table = await openTable(shelf, PLAYERS.slice(0, 1), OWNERS, PLAYERS);
    expect(relay.settledOf(BEN)).toEqual({ 1: 'taken' });
    expect(shelf.of(`token:${MIRA}`).purse).toEqual([{ name: 'Gold', amount: 25 }]);
  });

  it('leaves a write waiting while the campaign file can only be read', async () => {
    close();
    await load({ ...Object.fromEntries(device.vault.files), [BOOKS]: JSON.stringify({ campaignId: CAMPAIGN, format: 999, books: {} }) });
    relay.put(BEN, BEN_WRITES.filter(({ id }) => id === BEN_ID.coins));
    await open();
    expect(relay.asked).toEqual(['collect']);
    expect(books.of(CAMPAIGN, MIRA_BOOK)).toBeUndefined();
  });

  it.each(['create', 'process'] as const)('retries a failed %s and remembers the coins once across a restart and a lost reply', async (method) => {
    const start = method === 'process' ? 10 : 0;
    if (method === 'process') {
      campaignBookSource(books, CAMPAIGN).replace([...filedAtStart()]);
      await books.flush();
    }
    const coins = BEN_WRITES.find(({ id }) => id === BEN_ID.coins)!;
    relay.put(BEN, [coins]);
    const vault = device.vault.app.vault;
    vi.mocked(vault[method]).mockRejectedValueOnce(new Error('disk full'));
    await open();
    expect(relay.asked).toEqual(['collect']);
    expect(campaignBookSource(books, CAMPAIGN).read(MIRA_BOOK)?.purse[0]?.amount).toBe(start + 25);
    const handed = relay.copy();
    await advance(WAITING_AGAIN_MS);
    expect(relay.settledOf(BEN)).toEqual({ [coins.id]: 'taken' });
    const files = Object.fromEntries(device.vault.files);
    close();
    await load(files);
    expect(books.of(CAMPAIGN, MIRA_BOOK)?.purse[0]?.amount).toBe(start + 25);
    expect(lastWriteOf(books.of(CAMPAIGN, ownBookOf(BEN))?.taken ?? [], BEN_DEVICE)).toEqual([BEN_DEVICE, coins.id, 'taken']);
    relay = handed;
    await open();
    expect(relay.settledOf(BEN)).toEqual({ [coins.id]: 'taken' });
    expect(books.of(CAMPAIGN, MIRA_BOOK)?.purse[0]?.amount).toBe(start + 25);
  });
});
