import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteLinks, SaveBookRequest, SavedMessage } from '../../../../src/app/online/protocol/index.ts';
import type { LinkedNoteMessage } from '../../../../src/app/online/gm/book/NoteLinks.ts';
import type { BookAnswer } from '../../../../src/app/online/gm/savedBooks/bookRoutes.ts';
import type { BuiltBook } from '../../../../src/app/online/gm/savedBooks/savedBookOf.ts';
import { SAVE_END_MS, SAVE_READ_MS, SavedBooks } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';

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
  /** Where set, the notes are read once a test lets them be: it resolves every read under way. */
  let held: (() => void)[] | null;
  /** What each read of notes was told to go on by. */
  let goOns: (() => boolean)[];
  let books: SavedBooks;

  beforeEach(() => {
    vi.useFakeTimers();
    words = new Map([[ANA, 'one'], [BEN, 'one']]);
    players = [ANA, BEN];
    sent = [];
    answer = () => Promise.resolve('taken');
    noteReads = 0;
    noteChanges = 0;
    held = null;
    goOns = [];
    books = new SavedBooks({
      now: () => Date.now(),
      setTimer: (run, ms) => globalThis.setTimeout(run, ms) as unknown as number,
      clearTimer: (timer) => globalThis.clearTimeout(timer),
      players: () => players,
      build: (player) => (words.has(player) ? bookOf(words.get(player)!) : undefined),
      notes: (_links, goOn) => {
        goOns.push(goOn);
        noteReads += 1;
        const waiting = held;
        return waiting === null ? Promise.resolve<readonly LinkedNoteMessage[]>([]) : new Promise<readonly LinkedNoteMessage[]>((resolve) => waiting.push(() => resolve([])));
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
  const wordsOf = (player: string): unknown[] => sent.filter((save) => save.player === player).map(({ body }) => (body.book.messages[0] as unknown as { book: { word: string } }).book.word);
  /** Lets every read of notes under way end. */
  const release = async (): Promise<void> => {
    for (const resolve of held?.splice(0) ?? []) resolve();
    await vi.advanceTimersByTimeAsync(0);
  };

  it('never lets a save still reading notes land after the final one', async () => {
    held = [];
    await vi.advanceTimersByTimeAsync(31_000);
    expect(sent).toEqual([]);
    words.set(ANA, 'two');
    const saving = books.saveAll();
    await release();
    await release();
    await saving;
    expect(wordsOf(ANA)).toEqual(['two']);
  });

  it('reads notes for the end of a table only for a while, then sends what it has', async () => {
    held = [];
    const saving = books.saveAll();
    expect(goOns.map((goOn) => goOn())).toEqual([true, true]);
    await vi.advanceTimersByTimeAsync(SAVE_READ_MS);
    expect(goOns.map((goOn) => goOn())).toEqual([false, false]);
    await release();
    await saving;
    expect(savedTo()).toEqual([ANA, BEN]);
  });

  it('saves a change seen while a save was under way, though that save was taken', async () => {
    let answered: (answer: BookAnswer) => void = () => undefined;
    answer = () => new Promise((resolve) => (answered = resolve));
    words.delete(BEN);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(wordsOf(ANA)).toEqual(['one']);
    words.set(ANA, 'two');
    await vi.advanceTimersByTimeAsync(10_000);
    answered('taken');
    answer = () => Promise.resolve('taken');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(wordsOf(ANA)).toEqual(['one', 'two']);
  });

  it('sends nothing of a save under way once saving stopped, or for a player removed meanwhile', async () => {
    held = [];
    await vi.advanceTimersByTimeAsync(31_000);
    players = [ANA];
    await release();
    expect(savedTo()).toEqual([ANA]);
    words.set(ANA, 'two');
    await vi.advanceTimersByTimeAsync(60_000);
    books.stop();
    await release();
    expect(savedTo()).toEqual([ANA]);
  });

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

  it('stops for good where the server never takes one', async () => {
    answer = () => Promise.resolve('never');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(savedTo()).toEqual([ANA, BEN]);
    words.set(ANA, 'two');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(books.saveAll()).toBeNull();
    expect(savedTo()).toEqual([ANA, BEN]);
  });

  it('ends a table after its saves were answered, or after five seconds where the server says nothing', async () => {
    let ended = false;
    const hang = new Promise<BookAnswer>(() => undefined);
    answer = () => hang;
    const saving = books.saveAll();
    void saving?.then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(savedTo()).toEqual([ANA, BEN]);
    await vi.advanceTimersByTimeAsync(SAVE_END_MS - 1);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toBe(true);
  });

  it('sends as the table ends only the books that changed since they were last saved', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    sent = [];
    await books.saveAll();
    expect(sent).toEqual([]);
    words.set(BEN, 'two');
    await books.saveAll();
    expect(savedTo()).toEqual([BEN]);
    expect(wordSent()).toBe('two');
  });
});
