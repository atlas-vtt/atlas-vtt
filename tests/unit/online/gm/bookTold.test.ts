import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { WAITING_AGAIN_MS } from '../../../../src/app/online/gm/book/waiting/WaitingEdits.ts';
import { SAVE_EVERY_MS } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';
import { requests } from '../../../mocks/obsidian';
import { BEN_WRITES, BEN_ID, HEROES } from './waitingHarness.ts';
import { WaitingRelay } from './waitingRelay.ts';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, holdWorldMap, keptBooks, MIRA_BOOK, nameWorldMap, openTable, WORLD_MAP, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';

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

const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];

/** Every number Ben's page was told, in order, by the kind of message. */
const told = ({ pages }: OpenTable): (readonly [string, number | undefined])[] => pages.of(BEN).all('book', 'book-bag', 'book-item', 'book-sheet', 'book-statblock', 'book-taken').map((message) => [message.t, message.at]);
/** The number of the last whole book Ben's page was told, and of all it was told after it. */
const lastBook = (table: OpenTable): (number | undefined)[] => told(table).slice(told(table).findLastIndex(([t]) => t === 'book')).map(([, at]) => at);

describe('how new what a page is told of its player\'s book is', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
  });

  afterEach(() => {
    requests.answer = null;
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('answers the socket while a waiting edit settles without numbering the page past the missing bag', async () => {
    const relay = new WaitingRelay();
    requests.answer = async (request) => relay.answer(request) ?? { status: 204, json: null };
    const table = await openTable(new BookShelf(keptBooks()), PLAYERS, undefined, PLAYERS, HEROES);
    try {
      table.from(BEN, { t: 'book-parts', bag: true });
      await advance(1_000);
      const page = table.pages.of(BEN);
      const before = page.all('book').at(-1)?.at ?? 0;
      relay.step = (step) => {
        if (step === 'settle') table.from(BEN, { t: 'book-note', note: { id: '1'.repeat(24), title: 'From the table', body: '' }, by: '12345678', n: 1 });
      };
      relay.put(BEN, BEN_WRITES.filter(({ id }) => id === BEN_ID.coins));
      table.relay.outbox.waitingEdits();
      await advance(1_000);
      const at = relay.players.get(BEN)?.settled[0]?.at ?? 0;
      expect(at).toBeGreaterThan(before);
      const answer = page.all('book-taken').at(-1);
      expect(answer).toMatchObject({ outcome: 'taken', by: '12345678' });
      expect(answer?.at).toBeUndefined();
      const whole = page.all('book').at(-1);
      expect(whole?.at).toBeGreaterThan(at);
      expect(whole?.book.purse).toEqual([{ name: 'Gold', amount: 25 }]);
    } finally {
      table.online.stop();
      table.online.stop();
    }
  });

  describe('while Ben waits for the book with his coins', () => {
    let table: OpenTable;
    let relay: WaitingRelay;
    let books: ReturnType<typeof keptBooks>;

    beforeEach(async () => {
      relay = new WaitingRelay();
      requests.answer = async (request) => relay.answer(request) ?? { status: 204, json: null };
      books = keptBooks();
      table = await openTable(new BookShelf(books), PLAYERS, undefined, PLAYERS, HEROES);
      table.from(BEN, { t: 'book-parts', bag: true });
      await advance(1_000);
      relay.put(BEN, BEN_WRITES.filter(({ id }) => id === BEN_ID.coins));
    });

    afterEach(() => {
      table.online.stop();
      table.online.stop();
    });

    async function expectNextBag(): Promise<void> {
      const page = table.pages.of(BEN);
      const book = page.last('book');
      expect(book?.book.purse).toEqual([{ name: 'Gold', amount: 25 }]);
      books.put(HEROES.mira.assetId, { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 26 }] });
      await advance(100);
      expect(page.last('book-bag')?.bag.purse).toEqual([{ name: 'Gold', amount: 26 }]);
      expect(page.last('book-bag')?.at).toBeGreaterThan(book?.at ?? 0);
    }

    it('leaves a socket reply unnumbered after settling until the map and whole book arrive', async () => {
      const release = holdWorldMap();
      try {
        const page = table.pages.of(BEN);
        const before = table.pages.mark();
        relay.step = (step) => { if (step === 'settle') nameWorldMap(WORLD_MAP); };
        table.relay.outbox.waitingEdits();
        await advance(500);
        const at = relay.players.get(BEN)?.settled[0]?.at ?? 0;
        expect(at).toBeGreaterThan(0);
        table.from(BEN, { t: 'book-note', note: { id: '1'.repeat(24), title: 'After settling', body: '' }, by: '12345678', n: 1 });
        await advance(100);
        expect(page.since(before, 'book')).toEqual([]);
        expect(page.last('book-taken')).toMatchObject({ outcome: 'taken', by: '12345678' });
        expect(page.last('book-taken')?.at).toBeUndefined();
        release();
        await advance(1_000);
        expect(page.last('book')?.at).toBeGreaterThan(at);
        expect(page.last('book')?.book.notes).toMatchObject([{ title: 'After settling' }]);
        await expectNextBag();
      } finally {
        release();
      }
    });

    it.each(['request lost', 'reply lost', 'table over'])('waits for the next collect after a failed settlement (%s)', async (failure) => {
      const before = table.pages.mark();
      let first = true;
      requests.answer = async (request) => {
        if (first && request.url.endsWith('/settle')) {
          first = false;
          if (failure === 'reply lost') relay.answer(request);
          return { status: 503, json: null };
        }
        return relay.answer(request) ?? { status: 204, json: null };
      };
      table.relay.outbox.waitingEdits();
      await advance(500);
      expect(books.read(HEROES.mira.assetId)?.purse).toEqual([{ name: 'Gold', amount: 25 }]);
      expect(relay.waits()).toBe(failure !== 'reply lost');
      expect(table.pages.of(BEN).since(before, 'book', 'book-bag')).toEqual([]);
      if (failure === 'table over') relay.status = 409;
      await advance(WAITING_AGAIN_MS);
      expect(relay.waits()).toBe(failure === 'table over');
      expect(table.pages.of(BEN).since(before, 'book')).toHaveLength(1);
      await expectNextBag();
    });

    it('saves no book of a player whose changes wait to be settled as the table ends', async () => {
      const saved: string[] = [];
      requests.answer = async (request) => {
        if (request.method === 'PUT' && request.url.endsWith(`/books/${BEN}`)) saved.push(BEN);
        return request.url.endsWith('/settle') ? { status: 503, json: null } : relay.answer(request) ?? { status: 204, json: null };
      };
      table.relay.outbox.waitingEdits();
      await advance(500);
      table.online.stop();
      await advance(SAVE_EVERY_MS);
      expect(saved).toEqual([]);
    });

    it('keeps Ben held when only Ana fits in the next collect', async () => {
      relay = new WaitingRelay();
      relay.put(ANA, [{ id: 1, edit: { t: 'book-note', note: { id: '1'.repeat(24), title: 'Ana', body: '' }, by: '12345678', n: 1 } }]);
      relay.put(BEN, BEN_WRITES.filter(({ id }) => id === BEN_ID.coins));
      const before = table.pages.mark();
      relay.step = (step) => { if (step === 'collect') relay.status = 503; };
      table.relay.outbox.waitingEdits();
      await advance(500);
      relay.perCollect = 1;
      relay.status = null;
      relay.step = (step) => { if (step === 'settle') relay.status = 503; };
      await advance(WAITING_AGAIN_MS);
      expect(relay.settledOf(ANA)).toEqual({ 1: 'taken' });
      expect(relay.settledOf(BEN)).toEqual({});
      expect(table.pages.of(BEN).since(before, 'book', 'book-bag')).toEqual([]);
      relay.status = null;
      await advance(2 * WAITING_AGAIN_MS);
      expect(relay.settledOf(BEN)).toEqual({ [BEN_ID.coins ?? 0]: 'taken' });
      await expectNextBag();
    });

    it('sends the whole book and numbered parts when the relay refuses further settlements', async () => {
      relay.step = (step) => { if (step === 'collect') relay.status = 409; };
      table.relay.outbox.waitingEdits();
      await advance(1_000);
      expect(books.read(HEROES.mira.assetId)?.purse).toEqual([{ name: 'Gold', amount: 25 }]);
      expect(relay.settledOf(BEN)).toEqual({});
      await expectNextBag();
    });

    it('tells a player who comes back nothing of their book while what they changed waits to be settled, and saves it not, then the whole book', async () => {
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => { release = resolve; });
      const saved: string[] = [];
      requests.answer = async (request) => {
        const answer = relay.answer(request);
        if (request.method === 'PUT' && request.url.endsWith(`/books/${BEN}`)) saved.push(BEN);
        if (request.url.endsWith('/settle')) await held;
        return answer ?? { status: 204, json: null };
      };
      const before = table.pages.mark();
      try {
        table.relay.outbox.waitingEdits();
        await advance(500);
        table.relay.outbox.leave(BEN);
        table.relay.outbox.join({ id: BEN, name: 'Ben' });
        table.from(BEN, { t: 'book-parts', bag: true });
        await advance(SAVE_EVERY_MS);
        expect([table.pages.of(BEN).since(before, 'book', 'book-bag'), saved], 'the book with the coins in it gets out by no door').toEqual([[], []]);
      } finally {
        release();
        await advance(500);
      }
      expect(relay.settledOf(BEN)).toEqual({ [BEN_ID.coins ?? 0]: 'taken' });
      await expectNextBag();
    });
  });

  it('sends and saves no book again when consecutive collects report this table’s own numbers', async () => {
    const relay = new WaitingRelay();
    const saved: string[] = [];
    requests.answer = async (request) => {
      const player = PLAYERS.find(({ id }) => request.url.endsWith(`/books/${id}`));
      if (request.method === 'PUT' && player && typeof request.body === 'string') {
        const { at } = JSON.parse(request.body) as { at: number };
        relay.put(player.id, []);
        relay.players.get(player.id)!.at = at;
        saved.push(player.id);
      }
      return relay.answer(request) ?? { status: 204, json: null };
    };
    const table = await openTable(new BookShelf(keptBooks()), PLAYERS);
    try {
      await advance(SAVE_EVERY_MS);
      expect(new Set(saved)).toEqual(new Set([ANA, BEN]));
      const sent = (): number[] => PLAYERS.map(({ id }) => table.pages.of(id).all('book').length);
      const before = sent();
      saved.length = 0;
      const asks = relay.asked.length;
      for (let i = 0; i < 2; i++) {
        table.relay.outbox.waitingEdits();
        await advance(SAVE_EVERY_MS);
      }
      expect(relay.asked.slice(asks)).toEqual(['collect', 'collect']);
      expect({ sent: sent(), saved }).toEqual({ sent: before, saved: [] });
    } finally {
      table.online.stop();
      table.online.stop();
    }
  });

  it('rises with every part, stays for a book sent again unchanged, and goes on rising at the next table', async () => {
    const books = keptBooks();
    const shelf = new BookShelf(books);
    const first = await openTable(shelf, PLAYERS);
    first.from(BEN, { t: 'book-parts', bag: true });
    await advance(1_000);
    const [[, opened = 0] = []] = told(first);
    expect(opened).toBeGreaterThan(0);

    // A part: the GM puts coins into Mira's bag by hand.
    books.put(MIRA_BOOK, { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 3 }] });
    await advance(1_000);
    const [kind, part = 0] = told(first).at(-1) ?? [];
    expect([kind, part > opened]).toEqual(['book-bag', true]);

    // A rejoin after the part: a whole book, newer than the part, and the statblock that follows it as new.
    first.relay.outbox.leave(BEN);
    first.relay.outbox.join({ id: BEN, name: 'Ben' });
    await advance(1_000);
    const [rejoined = 0, ...after] = lastBook(first);
    expect(rejoined).toBeGreaterThan(part);
    expect(after).toEqual([rejoined]);

    // Sent again with nothing told since: only sent again, it is not newer.
    first.relay.outbox.leave(BEN);
    first.relay.outbox.join({ id: BEN, name: 'Ben' });
    await advance(1_000);
    expect(lastBook(first)).toEqual([rejoined, rejoined]);

    // The table stops, Atlas starts again a minute later: its first book is newer than all before.
    first.online.stop();
    await advance(60_000);
    const next = await openTable(shelf, PLAYERS);
    await advance(1_000);
    const [[, anew = 0] = []] = told(next);
    expect(anew).toBeGreaterThan(rejoined);
    next.online.stop();
    await advance(10_000);
  });
});
