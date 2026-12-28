import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteLinks, SaveBookRequest, SavedMessage } from '../../../../src/app/online/protocol/index.ts';
import type { LinkedNoteMessage } from '../../../../src/app/online/gm/book/NoteLinks.ts';
import type { BookAnswer } from '../../../../src/app/online/gm/savedBooks/bookRoutes.ts';
import type { BuiltBook } from '../../../../src/app/online/gm/savedBooks/savedBookOf.ts';
import { SAVE_END_MS, SavedBooks } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';

const ANA = 'anaanaanaanaanaanaan';
const BEN = 'benbenbenbenbenbenbe';

/** A book of one word, which a test changes. */
const bookOf = (word: string): BuiltBook => {
  const links: NoteLinks = {};
  return { messages: [{ t: 'book', book: { word } } as unknown as SavedMessage, { t: 'book-links', links }], found: [], links };
};

describe('the players\' saved books, paced', () => {
  let words: Map<string, string>;
  let players: string[];
  let sent: { player: string; body: SaveBookRequest }[];
  let answer: () => Promise<BookAnswer>;
  let noteReads: number;
  let noteChanges: number;
  let books: SavedBooks;

  beforeEach(() => {
    vi.useFakeTimers();
    words = new Map([[ANA, 'one'], [BEN, 'one']]);
    players = [ANA, BEN];
    sent = [];
    answer = () => Promise.resolve('taken');
    noteReads = 0;
    noteChanges = 0;
    books = new SavedBooks({
      now: () => Date.now(),
      setTimer: (run, ms) => globalThis.setTimeout(run, ms) as unknown as number,
      clearTimer: (timer) => globalThis.clearTimeout(timer),
      players: () => players,
      build: (player) => (words.has(player) ? bookOf(words.get(player)!) : undefined),
      notes: () => {
        noteReads += 1;
        return Promise.resolve<readonly LinkedNoteMessage[]>([]);
      },
      noteChanges: () => noteChanges,
      save: (player, body) => {
        sent.push({ player, body });
        return answer();
      },
    });
    books.start();
  });

  afterEach(() => {
    books.stop();
    vi.useRealTimers();
  });

  const savedTo = (): string[] => sent.map(({ player }) => player);
  const wordSent = (at = -1): unknown => (sent.at(at)?.body.book.messages[0] as unknown as { book: { word: string } } | undefined)?.book.word;

  it('waits for a book whose parts are still read', async () => {
    words.delete(BEN);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(savedTo()).toEqual([ANA]);
    words.set(BEN, 'late');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(savedTo()).toEqual([ANA, BEN]);
  });

  it('reads the notes links lead to again only where they may have changed, and sends nothing where the book reads the same', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    expect(noteReads).toBe(2);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(noteReads).toBe(2);
    noteChanges = 1;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(noteReads).toBe(4);
    expect(sent).toHaveLength(2);
  });

  it('tries a save that failed again with the next, a minute later', async () => {
    answer = () => Promise.resolve('later');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(savedTo()).toEqual([ANA, BEN]);
    answer = () => Promise.resolve('taken');
    await vi.advanceTimersByTimeAsync(50_000);
    expect(savedTo()).toEqual([ANA, BEN]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(savedTo()).toEqual([ANA, BEN, ANA, BEN]);
  });

  it('goes on saving when the server forgot a player the campaign no longer has, and stops for good where it never takes one', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    sent = [];
    answer = () => Promise.resolve('never');
    words.set(BEN, 'two');
    players = [ANA];
    books.playerLeft(BEN);
    await vi.advanceTimersByTimeAsync(0);
    expect(savedTo()).toEqual([]);
    words.set(ANA, 'two');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(savedTo()).toEqual([ANA]);
    words.set(ANA, 'three');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(books.saveAll()).toBeNull();
    expect(savedTo()).toEqual([ANA]);
  });

  it('ends a table after its saves were answered, or after five seconds where the server says nothing', async () => {
    let ended = false;
    const hang = new Promise<BookAnswer>(() => undefined);
    answer = () => hang;
    const saving = books.saveAll();
    expect(savedTo()).toEqual([ANA, BEN]);
    void saving?.then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(SAVE_END_MS - 1);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toBe(true);
  });

  it('sends as the table ends only the books that changed since they were last saved', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    sent = [];
    expect(books.saveAll()).toBeNull();
    words.set(BEN, 'two');
    await books.saveAll();
    expect(savedTo()).toEqual([BEN]);
    expect(wordSent()).toBe('two');
  });
});
