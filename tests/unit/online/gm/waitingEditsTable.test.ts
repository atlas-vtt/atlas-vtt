import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requests } from '../../../mocks/obsidian';
import { lastWriteOf, sheetBase, writeBase, type HandedWrite } from '../../../../src/app/online/protocol/index.ts';
import { REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf, type BookSource } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { characterSign } from '../../../../src/app/online/gm/book/bookSheet.ts';
import type { StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';
import { PARTY_BOOK } from '../../../../src/app/online/gm/book/partyMoves.ts';
import { ownBookOf } from '../../../../src/app/online/gm/book/playerWritings.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { WAITING_AGAIN_MS } from '../../../../src/app/online/gm/book/waiting/WaitingEdits.ts';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, MIRA, openTable, writable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes } from './statblockNotes.ts';
import { filedBooks, WaitingRelay } from './waitingRelay.ts';
import { ALL_ONCE, ANA_DEVICE, BEN_DEVICE, BEN_SEQ, BEN_WRITES, counted, filedAtStart, HEROES, MIRA_BOOK, MIRA_PATH, NOTE, OUTCOMES, OWNERS, PLAYERS, PLOT, TEMPLATE } from './waitingHarness.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

/** A note of Ana's own, numbered on her device as `n`. */
const anaNote = (n: number, by = ANA_DEVICE): HandedWrite['edit'] => ({ t: 'book-note', note: { id: n.toString(16).padStart(24, 'a'), title: `Note ${n}`, body: '' }, by, n });
const notesOf = (book: StoredBook | undefined): string[] => (book?.notes ?? []).map(({ title }) => title);

describe('what players changed in their saved books while no table was open, as the GM\'s Atlas collects it', () => {
  let relay: WaitingRelay;
  let disk: Map<string, StoredBook>;
  /** The campaign's books as the table reads them, what waits to be written down included. */
  let source: BookSource;
  let notes: StatblockNotes;
  let table: OpenTable | null;
  /** Where set, the relay answers a collect only once it settles. */
  let holdCollect: Promise<void> | null;
  /** Requests to the routes of what waits, answered by the relay or not. */
  let waitingAsks: number;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    relay = new WaitingRelay();
    disk = filedAtStart();
    source = filedBooks(disk);
    holdCollect = null;
    waitingAsks = 0;
    table = null;
    requests.answer = async (request) => {
      if (request.url.includes('/waiting/')) waitingAsks += 1;
      if (request.url.endsWith('/collect') && holdCollect !== null) await holdCollect;
      return relay.answer(request) ?? { status: 204, json: null };
    };
    workspace.leaves = [];
    workspace.presented = null;
    notes = new StatblockNotes().install();
    notes.put(MIRA_PATH, TEMPLATE, NOTE);
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
  });

  afterEach(() => {
    table?.online.stop();
    table?.online.stop();
    requests.answer = null;
    setQuestGate(null);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Lets the collect that waits go on. */
  let releaseCollect = (): void => undefined;

  /** The table opens with Ana there and Ben away; what waits is collected once its scene takes writes, or where `held` only once `releaseCollect` is called. */
  async function open(held = false): Promise<OpenTable> {
    holdCollect = new Promise((resolve) => {
      releaseCollect = (): void => {
        holdCollect = null;
        resolve();
      };
    });
    const opened = await openTable(new BookShelf(source), PLAYERS.slice(0, 1), OWNERS, PLAYERS, HEROES);
    table = opened;
    writable(opened.tab);
    // Ana's page reads the notes others share with her
    opened.from(ANA, { t: 'book-parts', tiles: true, fog: true, bag: true, shared: true });
    if (held) return opened;
    releaseCollect();
    await advance(REFUSAL_BOOK_MS + WAITING_AGAIN_MS * 4);
    return opened;
  }

  const hp = (opened: OpenTable): number | undefined => opened.tab.store.getState().objects.tokens[MIRA]?.resources?.hp?.current;
  const answered = (opened: OpenTable, player: string): unknown[] => opened.pages.of(player).all('book-taken').map(({ by, n, outcome }) => [by, n, outcome]);

  it('makes every change of a player who is away as theirs, once, and tells the relay only what is on disk, one not made before the next is made', async () => {
    const onDisk: boolean[] = [];
    relay.step = (step) => {
      if (step !== 'settle-before') return;
      const told = Math.max(...(relay.asked.at(-1) ?? '').split(' ').slice(2).map((each) => Number(each.split(':')[0])));
      onDisk.push((lastWriteOf(disk.get(ownBookOf(BEN))?.taken ?? [], BEN_DEVICE)?.[1] ?? 0) >= told);
    };
    relay.put(BEN, BEN_WRITES);
    const opened = await open();
    expect(counted(disk, notes.text(MIRA_PATH), hp(opened))).toEqual(ALL_ONCE);
    expect(relay.settledOf(BEN)).toEqual(OUTCOMES);
    expect(relay.waits()).toBe(false);
    const [refused, both] = [BEN_SEQ['gone item'] ?? 0, BEN_SEQ['hidden value'] ?? 0];
    expect(relay.asked).toEqual(['collect', `settle ${BEN} ${BEN_WRITES.slice(0, refused).map(({ seq }) => `${seq}:${OUTCOMES[seq]}`).join(' ')}`, `settle ${BEN} ${both}:both`]);
    expect(onDisk).toEqual([true, true]);
    // Ana hears of the note Ben shared with everyone, as from a page at the table, and of nothing else of his
    expect(JSON.stringify(opened.pages.of(ANA).all('book-shared'))).toContain('Goblins under the wheel');
    expect(answered(opened, ANA)).toEqual([]);
  });

  it('refuses party moves and additions that waited for an absent player and still takes their own edits', async () => {
    const item = '1'.repeat(24);
    const moves = [
      { t: 'book-party-coins', coin: 'Gold', amount: 5 },
      { t: 'book-party-add', id: item, count: 1, item: { name: 'Rope', type: null, price: null, description: null } },
      { t: 'book-party-take', items: [item], count: 1 },
      { t: 'book-party-give', items: [item], count: 1 },
    ];
    relay.put(BEN, moves.map((move, i) => ({ seq: i + 1, edit: { ...move, by: BEN_DEVICE, n: i + 1 } })));
    relay.put(BEN, [{ seq: 5, edit: anaNote(5, BEN_DEVICE) }]);
    await open();
    expect(disk.get(MIRA_BOOK)?.purse).toEqual([{ name: 'Gold', amount: 10 }]);
    expect(disk.get(PARTY_BOOK)).toBeUndefined();
    expect(relay.settledOf(BEN)).toEqual({ 1: 'refused', 2: 'refused', 3: 'refused', 4: 'refused', 5: 'taken' });
    expect(notesOf(disk.get(ownBookOf(BEN)))).toEqual(['Note 5']);
  });

  it('writes nothing over what the GM changed since, and answers both', async () => {
    notes.put(MIRA_PATH, TEMPLATE, NOTE.replace('speed: 30 ft.', 'speed: 35 ft.'));
    relay.put(BEN, BEN_WRITES.filter(({ seq }) => seq === BEN_SEQ.value));
    await open();
    expect(relay.settledOf(BEN)).toEqual({ [BEN_SEQ.value ?? 0]: 'both' });
    expect(notes.text(MIRA_PATH)).toContain('speed: 35 ft.');
  });

  it('tells nothing of a value hidden from the player, whatever their guess', async () => {
    const guess = (id: number, was: string): HandedWrite => ({ seq: id, edit: { t: 'book-field', key: 'plot', base: sheetBase(was), value: 'Nobody.', on: writeBase(characterSign(MIRA_BOOK), sheetBase(was)), by: BEN_DEVICE, n: id } });
    relay.put(BEN, [guess(1, PLOT), guess(2, 'Something else.')]);
    await open();
    expect(relay.settledOf(BEN)).toEqual({ 1: 'both', 2: 'both' });
    expect(notes.text(MIRA_PATH)).toContain(`plot: ${PLOT}`);
  });

  it('keeps nobody at the table waiting while it collects, and makes what waited as well', async () => {
    relay.put(ANA, [{ seq: 1, edit: anaNote(1) }, { seq: 2, edit: anaNote(2) }]);
    const opened = await open(true);
    opened.from(ANA, anaNote(3, 'c0c0c0c0'));
    await advance(1_000);
    expect(answered(opened, ANA)).toEqual([['c0c0c0c0', 3, 'taken']]);
    releaseCollect();
    await advance(3_000);
    expect(notesOf(source.read(ownBookOf(ANA))).sort()).toEqual(['Note 1', 'Note 2', 'Note 3']);
    expect(relay.settledOf(ANA)).toEqual({ 1: 'taken', 2: 'taken' });
  });

  it('does not make a write that needs one that was not made, nor any that needs that', async () => {
    notes.put(MIRA_PATH, TEMPLATE, NOTE.replace('speed: 30 ft.', 'speed: 35 ft.'));
    const value = BEN_WRITES.find(({ seq }) => seq === BEN_SEQ.value)!;
    const after = (id: number, needs: number[]): HandedWrite => ({ seq: id, edit: { ...anaNote(id, BEN_DEVICE), n: id }, needs: needs.map((n) => ({ by: BEN_DEVICE, n })) });
    relay.put(BEN, [value, after(101, [value.seq]), after(102, [101]), after(103, [])]);
    await open();
    expect(relay.settledOf(BEN)).toEqual({ [value.seq]: 'both', 101: 'both', 102: 'both', 103: 'taken' });
    expect(notesOf(source.read(ownBookOf(BEN)))).toEqual(['Note 103']);
  });

  it('answers the page for each collected write and follows them with a book that holds both', async () => {
    relay.put(ANA, [{ seq: 4, edit: anaNote(1) }, { seq: 9, edit: anaNote(2) }]);
    const opened = await open();
    const page = opened.pages.of(ANA);
    expect(answered(opened, ANA)).toEqual([[ANA_DEVICE, 1, 'taken'], [ANA_DEVICE, 2, 'taken']]);
    expect(page.last('book')).toMatchObject({ book: { notes: [{ title: 'Note 1' }, { title: 'Note 2' }] }, taken: [[ANA_DEVICE, 2, 'taken']] });
  });

  it('collects again while the relay says there is more, a player at a time', async () => {
    relay.perCollect = 1;
    relay.put(ANA, [{ seq: 1, edit: anaNote(1) }]);
    relay.put(BEN, BEN_WRITES);
    const opened = await open();
    expect(relay.asked.filter((asked) => asked === 'collect')).toHaveLength(2);
    expect(counted(disk, notes.text(MIRA_PATH), hp(opened))).toEqual(ALL_ONCE);
    expect(relay.waits()).toBe(false);
  });

  it('collects at the relay\'s word, once more for a word that came while it collected', async () => {
    const opened = await open();
    const before = relay.asked.length;
    relay.put(BEN, BEN_WRITES.slice(0, 1));
    opened.relay.outbox.waitingEdits();
    opened.relay.outbox.waitingEdits();
    relay.put(BEN, BEN_WRITES.slice(1, 2));
    await advance(3_000);
    expect(relay.asked.slice(before).filter((asked) => asked === 'collect')).toHaveLength(2);
    expect(relay.settledOf(BEN)).toEqual({ 1: 'taken', 2: 'taken' });
  });

  it.each(['welcome', 'waiting-writes'])('stays quiet after a 404 and collects again on %s', async (signal) => {
    relay.status = 404;
    const opened = await open();
    await advance(WAITING_AGAIN_MAX);
    expect(waitingAsks).toBe(1);
    relay.status = null;
    const writes = [{ seq: 1, edit: anaNote(1) }];
    if (signal === 'welcome') {
      relay.put(ANA, writes);
      opened.relay.outbox.welcome(PLAYERS.slice(0, 1));
    } else opened.relay.outbox.waitingEdits(relay.push(ANA, writes));
    await advance(3_000);
    expect(relay.asked).toEqual(['collect', `settle ${ANA} 1:taken`]);
    expect(notesOf(disk.get(ownBookOf(ANA)))).toEqual(['Note 1']);
  });

  it.each([405, 409])('ends without a word for this table where the relay answers %i', async (status) => {
    relay.status = status;
    const opened = await open();
    expect(waitingAsks).toBe(1);
    opened.relay.outbox.waitingEdits();
    opened.from(ANA, anaNote(1));
    await advance(WAITING_AGAIN_MAX);
    expect(waitingAsks).toBe(1);
    expect(answered(opened, ANA)).toEqual([[ANA_DEVICE, 1, 'taken']]);
  });

  it('tries again a moment later where the relay cannot be reached, and lets writes from the table go meanwhile', async () => {
    relay.status = 503;
    relay.put(BEN, BEN_WRITES);
    const opened = await open();
    opened.from(ANA, anaNote(1));
    await advance(1_000);
    expect(answered(opened, ANA)).toEqual([[ANA_DEVICE, 1, 'taken']]);
    relay.status = null;
    await advance(WAITING_AGAIN_MAX);
    expect(counted(disk, notes.text(MIRA_PATH), hp(opened))).toEqual(ALL_ONCE);
  });

  describe('stopped half way', () => {
    /** Ben's writes are made until the sheet's value, whose note is written only once the returned function is called. */
    async function halfWay(): Promise<{ opened: OpenTable; release: () => void }> {
      relay.put(BEN, BEN_WRITES);
      const release = notes.hold();
      const opened = await open(true);
      releaseCollect();
      await advance(100);
      expect(relay.asked).toEqual(['collect']);
      expect(notes.writes).toEqual([]);
      return { opened, release };
    }

    it('makes nothing more and tells nothing for a player removed from the campaign meanwhile', async () => {
      const { opened, release } = await halfWay();
      opened.online.removeFromCampaign(BEN);
      release();
      await advance(WAITING_AGAIN_MAX);
      expect(relay.asked.filter((asked) => asked.startsWith('settle'))).toEqual([]);
      expect(notes.writes).toHaveLength(1);
      expect(counted(disk, notes.text(MIRA_PATH), hp(opened))).toMatchObject({ speed: '40 ft.', sly: 0, roar: 0 });
    });

    it('finishes the write under way with the preceding ones and leaves the rest for next time', async () => {
      const { opened, release } = await halfWay();
      opened.online.stop();
      release();
      await advance(WAITING_AGAIN_MAX);
      expect(relay.settledOf(BEN)).toEqual({ 1: 'taken', 2: 'taken', 3: 'taken', 4: 'taken', 5: 'taken', 6: 'taken', 7: 'taken' });
      expect(notes.writes).toHaveLength(1);
      expect(relay.players.get(BEN)?.handed).toHaveLength(BEN_WRITES.length - 7);
    });
  });

  it('keeps what a player who is away changed in the book they are sent once they come', async () => {
    relay.put(BEN, BEN_WRITES);
    const opened = await open();
    opened.relay.outbox.join(PLAYERS[1]!);
    await advance(1_000);
    const book = JSON.stringify(opened.pages.of(BEN).all('book').at(-1));
    for (const shown of ['The mill', 'Rope', 'Belt']) expect(book).toContain(shown);
    expect(opened.pages.of(BEN).all('book-taken')).toEqual([]);
    expect(notesOf(disk.get(ownBookOf(BEN))).filter((title) => title === 'The mill')).toHaveLength(1);
  });
});

const WAITING_AGAIN_MAX = 120_000;
