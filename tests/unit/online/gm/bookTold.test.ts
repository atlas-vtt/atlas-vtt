import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { SAVE_EVERY_MS } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';
import { requests } from '../../../mocks/obsidian';
import { BEN_WRITES, BEN_ID, HEROES } from './waitingHarness.ts';
import { WaitingRelay } from './waitingRelay.ts';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, keptBooks, MIRA_BOOK, openTable, type OpenTable } from './bookTableHarness.ts';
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
