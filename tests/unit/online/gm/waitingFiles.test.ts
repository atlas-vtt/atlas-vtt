// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignBooks } from '../../../../src/app/campaigns/players/CampaignBooks';
import { bookIn } from '../../../../src/app/campaigns/players/booksFile';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { campaignBookSource } from '../../../../src/app/online/gm/book/campaignBookSource.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { gatedStatblocks, setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { NoteFieldWriter } from '../../../../src/app/statblocks/notes/NoteFieldWriter';
import * as notices from '../../../../src/app/ui/notice';
import { CAMPAIGN, partyDevice, type PartyDevice } from '../../../helpers/partyDevice';
import { requests } from '../../../mocks/obsidian';
import { noteHarness } from '../../statblocks/notes/noteHarness';
import { ANA, ANA_OWN, BEN, BEN_OWN, MAP, MIRA, openTable, writable, type OpenTable } from './bookTableHarness.ts';
import { workspace } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes } from './statblockNotes.ts';
import { ANA_DEVICE, BEN_DEVICE, BEN_SEQ, BEN_WRITES, HEROES, MIRA_BOOK, MIRA_PATH, NOTE, OWNERS, PLAYERS, TEMPLATE } from './waitingHarness.ts';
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

describe('one file that cannot be saved at a running table', () => {
  let relay: WaitingRelay;
  let notes: StatblockNotes;
  let device: PartyDevice;
  let books: CampaignBooks;
  let table: OpenTable;

  async function open(files?: Record<string, string>): Promise<void> {
    device = partyDevice(files);
    await device.ready;
    books = CampaignBooks.open(device.vault.app);
    await books.load();
    notes = new StatblockNotes().install();
    notes.put(MIRA_PATH, TEMPLATE, NOTE);
    table = await openTable(new BookShelf(campaignBookSource(books, CAMPAIGN)), PLAYERS.slice(0, 1), OWNERS, PLAYERS, HEROES);
    writable(table.tab);
  }

  function close(): void {
    table.online.stop();
    table.online.stop();
    CampaignBooks.release(device.vault.app);
    device.release();
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    relay = new WaitingRelay();
    requests.answer = async (request) => relay.answer(request) ?? { status: 204, json: null };
    workspace.leaves = [];
    workspace.presented = null;
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
    await open();
  });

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

  function change(path: string): void {
    relay.put(BEN, BEN_WRITES.filter(({ seq }) => seq === BEN_SEQ.coins || seq === (path === MAP ? BEN_SEQ.resource : BEN_SEQ.word)));
    relay.put(ANA, [{ seq: 1, edit: { t: 'book-purse', from: [], purse: [{ name: 'Gold', amount: 5 }], by: ANA_DEVICE, n: 1 } }]);
    table.relay.outbox.waitingEdits();
  }

  async function onlyAnaSaved(): Promise<void> {
    const disk = (await books.onDisk(CAMPAIGN))!;
    expect(bookIn(disk, HEROES.brannoch.assetId)?.purse).toEqual([{ name: 'Gold', amount: 5 }]);
    expect(bookIn(disk, ANA_OWN)?.taken).toEqual([[ANA_DEVICE, 1, 'taken']]);
    expect(relay.settledOf(ANA)).toEqual({ 1: 'taken' });
    expect(bookIn(disk, MIRA_BOOK)).toBeUndefined();
    expect(bookIn(disk, BEN_OWN)).toBeUndefined();
    expect(relay.settledOf(BEN)).toEqual({});
  }

  it.each([MIRA_PATH, MAP])('keeps Ben waiting for %s and saves Ana, then saves Ben once', async (path) => {
    const notice = vi.spyOn(notices, 'showNotice');
    const save = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('disk full'));
    if (path === MAP) Object.assign(table.tab.store, { flushStorage: save });
    else vi.spyOn(gatedStatblocks, 'save').mockImplementation(save);
    change(path);
    await advance(12_000);
    await onlyAnaSaved();
    expect(save).toHaveBeenCalledTimes(3);
    expect(notice.mock.calls.map(([text]) => text)).toEqual([`Atlas could not save “${path}”. It will keep trying.`]);
    expect(campaignBookSource(books, CAMPAIGN).read(MIRA_BOOK)?.purse[0]?.amount).toBe(25);
    save.mockResolvedValue(undefined);
    await advance(4_100);
    const disk = (await books.onDisk(CAMPAIGN))!;
    const seq = path === MAP ? BEN_SEQ.resource! : BEN_SEQ.word!;
    expect(bookIn(disk, BEN_OWN)?.taken).toEqual([[BEN_DEVICE, seq, 'taken']]);
    expect(bookIn(disk, MIRA_BOOK)?.purse[0]?.amount).toBe(25);
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.coins!]: 'taken', [seq]: 'taken' });
    if (path === MAP) expect(table.tab.store.getState().objects.tokens[MIRA]?.resources?.hp?.current).toBe(2);
    else expect(notes.text(MIRA_PATH).match(/Sly/g)).toHaveLength(1);
  });

  it('waits for the note on disk after Ben’s editor failed to save and closed', async () => {
    const vault = noteHarness({ [MIRA_PATH]: NOTE });
    const view = vault.open(MIRA_PATH);
    const writer = NoteFieldWriter.forApp(vault.app);
    vi.spyOn(gatedStatblocks, 'write').mockImplementation((path, patches) => writer.write(path, patches));
    vi.spyOn(gatedStatblocks, 'save').mockImplementation((path) => writer.flush(path, true));
    view.save.mockRejectedValueOnce(new Error('disk full'));
    change(MIRA_PATH);
    await advance(2_500);
    expect(view.editor.getValue()).toContain('Sly');
    await onlyAnaSaved();
    vault.close(view);
    vi.mocked(vault.app.vault.process).mockRejectedValueOnce(new Error('still full'));
    await advance(2_000);
    await onlyAnaSaved();
    expect(vault.files.get(MIRA_PATH)).toBe(NOTE);

    const atSettlement: string[] = [];
    relay.step = (step) => {
      if (step === 'settle-before') atSettlement.push(vault.files.get(MIRA_PATH)!);
    };
    await advance(4_000);
    expect(atSettlement).toHaveLength(1);
    expect(atSettlement[0]?.match(/Sly/g)).toHaveLength(1);
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.coins!]: 'taken', [BEN_SEQ.word!]: 'taken' });
    NoteFieldWriter.release(vault.app);
  });

  it('backs off while the books file cannot be created and settles only after it is written', async () => {
    const notice = vi.spyOn(notices, 'showNotice');
    const create = vi.mocked(device.vault.app.vault.create);
    const save = create.getMockImplementation()!;
    create.mockRejectedValue(new Error('disk full'));
    relay.put(BEN, BEN_WRITES.filter(({ seq }) => seq === BEN_SEQ.coins));
    table.relay.outbox.waitingEdits();
    await advance(12_000);
    expect(create).toHaveBeenCalledTimes(3);
    expect(notice.mock.calls.map(([text]) => text)).toEqual(['Atlas could not save “books.json”. It will keep trying.']);
    expect(await books.onDisk(CAMPAIGN)).toBeNull();
    expect(relay.settledOf(BEN)).toEqual({});
    create.mockImplementation(save);
    await advance(4_100);
    expect(bookIn((await books.onDisk(CAMPAIGN))!, MIRA_BOOK)?.purse[0]?.amount).toBe(25);
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.coins!]: 'taken' });
  });

  it('lets Ana finish while Ben’s editor is still saving', async () => {
    const held = Promise.withResolvers<void>();
    vi.spyOn(gatedStatblocks, 'save').mockReturnValue(held.promise);
    change(MIRA_PATH);
    await advance(2_500);
    await onlyAnaSaved();
    held.resolve();
    await advance(100);
    expect(relay.settledOf(BEN)[BEN_SEQ.word!]).toBe('taken');
  });

  it('makes the change again once after a restart with only the files that reached disk', async () => {
    vi.spyOn(gatedStatblocks, 'save').mockRejectedValue(new Error('disk full'));
    change(MIRA_PATH);
    await advance(10_000);
    expect(notes.text(MIRA_PATH)).toContain('Sly');
    await onlyAnaSaved();
    const disk = Object.fromEntries(device.vault.files);
    const handed = relay.copy();
    close();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    relay = handed;
    await open(disk);
    await advance(4_000);
    expect(notes.text(MIRA_PATH).match(/Sly/g)).toHaveLength(1);
    expect(bookIn((await books.onDisk(CAMPAIGN))!, MIRA_BOOK)?.purse[0]?.amount).toBe(25);
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.coins!]: 'taken', [BEN_SEQ.word!]: 'taken' });
  });
});
