import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignPlay } from '../../../../src/app/campaigns/campaignPlay';
import { PartySync } from '../../../../src/app/campaigns/partyValues/PartySync';
import { CampaignBooks } from '../../../../src/app/campaigns/players/CampaignBooks';
import { bookIn } from '../../../../src/app/campaigns/players/booksFile';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { campaignBookSource } from '../../../../src/app/online/gm/book/campaignBookSource.ts';
import { ownBookOf } from '../../../../src/app/online/gm/book/playerWritings.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { gatedStatblocks, setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { WAITING_AGAIN_MS } from '../../../../src/app/online/gm/book/waiting/WaitingEdits.ts';
import { lastWriteOf } from '../../../../src/app/online/protocol/index.ts';
import { CAMPAIGN, CAMPAIGN_FOLDER, CHARACTERS_PATH, partyDevice, type PartyDevice } from '../../../helpers/partyDevice';
import { requests } from '../../../mocks/obsidian';
import { BEN, MIRA, openTable, writable, type OpenTable } from './bookTableHarness.ts';
import { app, workspace } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes } from './statblockNotes.ts';
import { BEN_DEVICE, BEN_SEQ, BEN_WRITES, filedAtStart, HEROES, MIRA_BOOK, MIRA_PATH, NOTE, OWNERS, PLAYERS, TEMPLATE } from './waitingHarness.ts';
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
    PartySync.release(app);
    CampaignPlay.forApp(app).stop();
    device.release();
  }

  afterEach(() => {
    close();
    requests.answer = null;
    setQuestGate(null);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function open(heroes: Parameters<typeof openTable>[4] = HEROES): Promise<OpenTable> {
    table = await openTable(new BookShelf(campaignBookSource(books, CAMPAIGN)), PLAYERS.slice(0, 1), OWNERS, PLAYERS, heroes);
    writable(table.tab);
    return table;
  }

  async function away(statblockPath?: string): Promise<OpenTable> {
    CampaignPlay.forApp(app).play(CAMPAIGN);
    PartySync.register(app, device.sync);
    const opened = await open({ mira: { assetId: 'pc-bram', imagePath: 'tokens/bram.png', ...(statblockPath && { statblockPath }) } });
    const scene = opened.tab.store.getState();
    const tokens = { ...scene.objects.tokens };
    delete tokens[MIRA];
    opened.tab.store.set({ ...scene, objects: { ...scene.objects, tokens } });
    await advance(1_000);
    return opened;
  }

  async function receipt(): Promise<unknown> {
    const file = await books.onDisk(CAMPAIGN);
    return file ? bookIn(file, ownBookOf(BEN))?.taken ?? [] : [];
  }

  function step(opened: OpenTable): void {
    relay.put(BEN, [{ seq: 1, edit: { t: 'book-resource', key: 'hp', add: -1, by: BEN_DEVICE, n: 1 } }]);
    opened.relay.outbox.waitingEdits();
  }

  it('waits for the open editor of a changed note without saving the scene', async () => {
    const notes = new StatblockNotes().install();
    notes.put(MIRA_PATH, TEMPLATE, NOTE);
    const opened = await open();
    const scene = vi.fn();
    Object.assign(opened.tab.store, { flushStorage: scene });
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const save = vi.spyOn(gatedStatblocks, 'save').mockReturnValue(held);
    relay.put(BEN, BEN_WRITES.filter(({ seq }) => seq === BEN_SEQ.word || seq === BEN_SEQ.value));
    opened.relay.outbox.waitingEdits();
    await advance(2_500);
    expect(notes.text(MIRA_PATH)).toContain('Sly');
    expect(notes.text(MIRA_PATH)).toContain('40 ft.');
    expect(relay.settledOf(BEN)).toEqual({});
    expect(await receipt()).toEqual([]);
    release();
    await advance(100);
    expect(await receipt()).toEqual([[BEN_DEVICE, BEN_SEQ.word, 'taken']]);
    expect(save.mock.calls).toEqual([[MIRA_PATH]]);
    expect(scene).not.toHaveBeenCalled();
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.word ?? 0]: 'taken', [BEN_SEQ.value ?? 0]: 'taken' });
  });

  it('waits for the character file before telling the relay', async () => {
    const opened = await away();
    const { vault } = device.vault.app;
    const create = vi.mocked(vault.create).getMockImplementation()!;
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(vault.create).mockImplementation(async (path, text, options) => {
      if (path === CHARACTERS_PATH) await held;
      return create(path, text, options);
    });
    step(opened);
    await advance(3_000);
    expect(device.sync.value(CAMPAIGN, 'pc-bram', 'hp')?.current).toBe(3);
    expect(device.vault.files.has(CHARACTERS_PATH)).toBe(false);
    expect(relay.settledOf(BEN)).toEqual({});
    expect(await receipt()).toEqual([]);
    release();
    await advance(100);
    expect(JSON.parse(device.vault.files.get(CHARACTERS_PATH)!)).toMatchObject({ characters: { 'pc-bram': { resources: { hp: { current: 3 } } } } });
    expect(await receipt()).toEqual([[BEN_DEVICE, 1, 'taken']]);
    expect(relay.settledOf(BEN)).toEqual({ 1: 'taken' });
  });

  it('retries a failed character save without taking a second step', async () => {
    const opened = await away();
    device.sync.setValue(CAMPAIGN, 'pc-bram', 'hp', { current: 4, max: 12 });
    await device.sync.flush();
    vi.mocked(device.vault.app.vault.process).mockRejectedValueOnce(new Error('disk full'));
    step(opened);
    await advance(1_000);
    expect(relay.settledOf(BEN)).toEqual({});
    expect(await receipt()).toEqual([]);
    await advance(2 * WAITING_AGAIN_MS);
    expect(JSON.parse(device.vault.files.get(CHARACTERS_PATH)!)).toMatchObject({ characters: { 'pc-bram': { resources: { hp: { current: 3 } } } } });
    expect(relay.settledOf(BEN)).toEqual({ 1: 'taken' });
  });

  it('keeps a failed second value waiting while another edit of the batch takes time', async () => {
    const notes = new StatblockNotes().install();
    notes.put(MIRA_PATH, TEMPLATE, NOTE);
    const opened = await away(MIRA_PATH);
    const release = notes.hold();
    vi.mocked(device.vault.app.vault.process).mockRejectedValueOnce(new Error('disk full'));
    relay.put(BEN, [
      { seq: 1, edit: { t: 'book-resource', key: 'hp', add: -1, by: BEN_DEVICE, n: 1 } },
      { seq: 2, edit: { t: 'book-resource', key: 'hp', add: -1, by: BEN_DEVICE, n: 2 } },
      { seq: 3, edit: { t: 'book-list', op: 'add', key: 'tags', item: 'Sly', by: BEN_DEVICE, n: 3 } },
    ]);
    opened.relay.outbox.waitingEdits();
    await advance(1_000);
    expect(device.sync.value(CAMPAIGN, 'pc-bram', 'hp')?.current).toBe(2);
    release();
    await advance(100);
    expect(notes.text(MIRA_PATH)).toContain('Sly');
    expect(relay.settledOf(BEN)).toEqual({});
    await advance(2 * WAITING_AGAIN_MS);
    expect(JSON.parse(device.vault.files.get(CHARACTERS_PATH)!)).toMatchObject({ characters: { 'pc-bram': { resources: { hp: { current: 2 } } } } });
    expect(relay.settledOf(BEN)).toEqual({ 1: 'taken', 2: 'taken', 3: 'taken' });
  });

  it('saves the shared scene once for thirty steps and waits for it before settling', async () => {
    const opened = await open({ mira: { assetId: MIRA_BOOK, resources: { hp: { current: 40, max: 50 } } } });
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const second = Promise.withResolvers<void>();
    const save = vi.fn(() => second.promise).mockReturnValueOnce(held);
    Object.assign(opened.tab.store, { flushStorage: save });
    const steps = Array.from({ length: 30 }, (_, i) => ({ seq: i + 1, edit: { t: 'book-resource', key: 'hp', add: -1, by: BEN_DEVICE, n: i + 1 } }));
    relay.put(BEN, steps);
    opened.relay.outbox.waitingEdits();
    await advance(2_500);
    expect(opened.tab.store.getState().objects.tokens[MIRA]?.resources?.hp?.current).toBe(10);
    expect(relay.settledOf(BEN)).toEqual({});
    expect(await receipt()).toEqual([]);
    expect(save.mock.calls).toEqual([[opened.tab.store.getState().mapPath]]);
    opened.relay.outbox.waitingEdits(relay.push(BEN, [{ seq: 31, edit: { ...steps[0]!.edit, n: 31 } }]));
    expect(opened.tab.store.getState().objects.tokens[MIRA]?.resources?.hp?.current).toBe(9);
    release();
    await advance(100);
    expect(await receipt()).toEqual([]);
    second.resolve();
    await advance(100);
    expect(await receipt()).toEqual([[BEN_DEVICE, 31, 'taken']]);
    expect(relay.settledOf(BEN)).toEqual(Object.fromEntries(steps.map(({ seq }) => [seq, 'taken'])));
    await advance(WAITING_AGAIN_MS);
    expect(relay.settledOf(BEN)[31]).toBe('taken');
  });

  it('saves the books without a note that can never be saved, after three tries', async () => {
    const notes = new StatblockNotes().install();
    notes.put(MIRA_PATH, TEMPLATE, NOTE);
    const opened = await open();
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const save = vi.spyOn(gatedStatblocks, 'save').mockRejectedValue(new Error('gone'));
    relay.put(BEN, BEN_WRITES.filter(({ seq }) => seq === BEN_SEQ.word || seq === BEN_SEQ.coins));
    opened.relay.outbox.waitingEdits();
    await advance(2_500);
    expect(await receipt()).toEqual([]);
    await advance(8_000);
    expect(save).toHaveBeenCalledTimes(3);
    expect(await receipt()).toEqual([[BEN_DEVICE, BEN_SEQ.word, 'taken']]);
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.coins ?? 0]: 'taken', [BEN_SEQ.word ?? 0]: 'taken' });
    expect(reported).toHaveBeenCalled();
  });

  it('leaves coins waiting while the campaign has no source for receipts', async () => {
    const shelf = new BookShelf();
    relay.put(BEN, [{ seq: 1, edit: { t: 'book-purse', purse: [{ name: 'Gold', amount: 25 }], by: BEN_DEVICE, n: 1 } }]);
    table = await openTable(shelf, PLAYERS.slice(0, 1), OWNERS, PLAYERS);
    await advance(2_000);
    expect(relay.settledOf(BEN)).toEqual({});
    expect(shelf.of(`token:${MIRA}`).purse).toEqual([]);
  });

  it('asks the player again where only the receipt would survive a restart', async () => {
    relay.put(BEN, [{ seq: 1, edit: { t: 'book-purse', purse: [{ name: 'Gold', amount: 25 }], by: BEN_DEVICE, n: 1 } }]);
    await open({});
    expect(relay.settledOf(BEN)).toEqual({ 1: 'both' });
    expect(await receipt()).toEqual([[BEN_DEVICE, 1, 'both']]);
  });

  it('leaves a write waiting while the campaign file can only be read', async () => {
    close();
    await load({ ...Object.fromEntries(device.vault.files), [BOOKS]: JSON.stringify({ campaignId: CAMPAIGN, format: 999, books: {} }) });
    relay.put(BEN, BEN_WRITES.filter(({ seq }) => seq === BEN_SEQ.coins));
    await open();
    expect(relay.asked).toEqual(['collect']);
    expect(books.of(CAMPAIGN, MIRA_BOOK)).toBeUndefined();
  });

  it('answers the page through a failed save and settles only after the retry', async () => {
    table = await openTable(new BookShelf(campaignBookSource(books, CAMPAIGN)), PLAYERS, OWNERS, PLAYERS, HEROES);
    table.from(BEN, { t: 'book-parts', bag: true });
    await advance(1_000);
    const page = table.pages.of(BEN);
    const before = table.pages.mark();
    const create = vi.mocked(device.vault.app.vault.create);
    const working = create.getMockImplementation()!;
    create.mockRejectedValue(new Error('disk full'));
    relay.put(BEN, BEN_WRITES.filter(({ seq }) => seq === BEN_SEQ.coins));
    table.relay.outbox.waitingEdits();
    await advance(2_500);
    expect(campaignBookSource(books, CAMPAIGN).read(MIRA_BOOK)?.purse[0]?.amount).toBe(25);
    expect(relay.settledOf(BEN)).toEqual({});
    expect(page.since(before, 'book-taken')).toMatchObject([{ by: BEN_DEVICE, outcome: 'taken' }]);
    create.mockImplementation(working);
    table.from(BEN, { t: 'book-note', note: { id: '1'.repeat(24), title: 'While waiting', body: '' }, by: '12345678', n: 1 });
    await advance(100);
    expect(page.last('book-taken')).toMatchObject({ outcome: 'taken', by: '12345678' });
    await advance(2 * WAITING_AGAIN_MS);
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.coins ?? 0]: 'taken' });
    expect(page.since(before, 'book')).toHaveLength(1);
    expect(page.last('book')?.book.purse).toEqual([{ name: 'Gold', amount: 25 }]);
    expect(page.last('book')?.book.notes).toMatchObject([{ title: 'While waiting' }]);
  });

  it.each(['create', 'process'] as const)('retries a failed %s and remembers the coins once across a restart and a lost reply', async (method) => {
    const start = method === 'process' ? 10 : 0;
    if (method === 'process') {
      campaignBookSource(books, CAMPAIGN).replace([...filedAtStart()]);
      await books.flush();
    }
    const coins = BEN_WRITES.find(({ seq }) => seq === BEN_SEQ.coins)!;
    relay.put(BEN, [coins]);
    const vault = device.vault.app.vault;
    vi.mocked(vault[method]).mockRejectedValueOnce(new Error('disk full'));
    await open();
    expect(relay.asked).toEqual(['collect']);
    expect(campaignBookSource(books, CAMPAIGN).read(MIRA_BOOK)?.purse[0]?.amount).toBe(start + 25);
    const handed = relay.copy();
    await advance(2 * WAITING_AGAIN_MS);
    expect(relay.settledOf(BEN)).toEqual({ [coins.seq]: 'taken' });
    const files = Object.fromEntries(device.vault.files);
    close();
    await load(files);
    expect(books.of(CAMPAIGN, MIRA_BOOK)?.purse[0]?.amount).toBe(start + 25);
    expect(lastWriteOf(books.of(CAMPAIGN, ownBookOf(BEN))?.taken ?? [], BEN_DEVICE)).toEqual([BEN_DEVICE, coins.edit.n, 'taken']);
    relay = handed;
    await open();
    await advance(2_000);
    expect(relay.settledOf(BEN)).toEqual({ [coins.seq]: 'taken' });
    expect(books.of(CAMPAIGN, MIRA_BOOK)?.purse[0]?.amount).toBe(start + 25);
  });
});
