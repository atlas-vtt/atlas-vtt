import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteLinks, SavedBook, SavedMessage } from '../../../../src/app/online/protocol/index.ts';
import { withinSpan, type ReadSpan } from '../../../../src/app/online/gm/book/linkedNoteReads.ts';
import type { LinkedNoteMessage } from '../../../../src/app/online/gm/book/NoteLinks.ts';
import type { BookAnswer } from '../../../../src/app/online/gm/savedBooks/bookRoutes.ts';
import type { BuiltBook } from '../../../../src/app/online/gm/savedBooks/savedBookOf.ts';
import { SAVE_END_MS, SAVE_READ_MS, SavedBooks } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';

const ANA = 'anaanaanaanaanaanaan';
const BEN = 'benbenbenbenbenbenbe';
const NOTE = { t: 'linked-note', id: 'n'.repeat(24), note: { title: 'Note', body: 'A note.' } } as LinkedNoteMessage;

/** A book of one word, which a test changes. */
const bookOf = (word: string): BuiltBook => {
  const links: NoteLinks = {};
  return { messages: [{ t: 'book', book: { word } } as unknown as SavedMessage, { t: 'book-links', links }], found: [], links };
};

describe('the players\' saved books, paced', () => {
  let words: Map<string, string>;
  let players: string[];
  let sent: { player: string; book: SavedBook }[];
  let answer: () => Promise<BookAnswer>;
  let noteReads: number;
  let noteChanges: number;
  /** The one note every book links to: read already, or not, which a read then takes; where `held` is set, reads wait until a test lets them end. */
  let noteRead: boolean;
  let held: (() => void)[] | null;
  /** What each read of notes was told to go on by. */
  let spans: ReadSpan[];
  let books: SavedBooks;

  beforeEach(() => {
    vi.useFakeTimers();
    words = new Map([[ANA, 'one'], [BEN, 'one']]);
    players = [ANA, BEN];
    sent = [];
    answer = () => Promise.resolve('taken');
    noteReads = 0;
    noteChanges = 0;
    noteRead = false;
    held = null;
    spans = [];
    books = new SavedBooks({
      now: () => Date.now(),
      setTimer: (run, ms) => globalThis.setTimeout(run, ms) as unknown as number,
      clearTimer: (timer) => globalThis.clearTimeout(timer),
      players: () => players,
      build: (player) => (words.has(player) ? bookOf(words.get(player)!) : undefined),
      // As `LinkedNoteReads` reads: a note read already at once, another only while the span is open, and waited for until it closes.
      notes: async (_links, span) => {
        spans.push(span);
        noteReads += 1;
        if (!noteRead) {
          const waiting = held;
          const read = waiting === null ? Promise.resolve(true) : new Promise<boolean>((resolve) => waiting.push(() => resolve(true)));
          if (!span.open() || (await withinSpan(read, span)) === undefined) {
            span.missed += 1;
            return [];
          }
          noteRead = true;
        }
        return [NOTE];
      },
      noteChanges: () => noteChanges,
      save: (player, book) => {
        sent.push({ player, book });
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
  const wordOf = (book: SavedBook): unknown => (book.messages[0] as unknown as { book: { word: string } }).book.word;
  const wordsOf = (player: string): unknown[] => sent.filter((save) => save.player === player).map(({ book }) => wordOf(book));
  const notesIn = (book: SavedBook | undefined): number => book?.messages.filter(({ t }) => t === 'linked-note').length ?? -1;
  /** Lets every read of notes under way end. */
  const release = async (): Promise<void> => {
    for (const resolve of held?.splice(0) ?? []) resolve();
    await vi.advanceTimersByTimeAsync(0);
  };

  it('never lets a save still reading notes land after the last one', async () => {
    held = [];
    await vi.advanceTimersByTimeAsync(31_000);
    expect(sent).toEqual([]);
    words.set(ANA, 'two');
    const ending = books.end();
    await release();
    await ending;
    expect(wordsOf(ANA)).toEqual(['two']);
  });

  it('reads notes as the table ends only for a while, then sends what it has', async () => {
    held = [];
    const ending = books.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(spans.map((span) => span.open())).toEqual([true, true]);
    await vi.advanceTimersByTimeAsync(SAVE_READ_MS);
    expect(spans.map((span) => span.open())).toEqual([false, false]);
    expect(savedTo()).toEqual([ANA, BEN]);
    expect(sent.map(({ book }) => notesIn(book))).toEqual([0, 0]);
    await ending;
    const sentBefore = sent.length;
    await release();
    await vi.advanceTimersByTimeAsync(SAVE_END_MS);
    expect(sent).toHaveLength(sentBefore);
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
    books.playerRemoved(BEN);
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
    expect(books.end()).toBeNull();
    expect(savedTo()).toEqual([ANA, BEN]);
  });

  it('ends a table after its saves were answered, or after five seconds where the server says nothing', async () => {
    let ended = false;
    answer = () => new Promise<BookAnswer>(() => undefined);
    void books.end()?.then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(savedTo()).toEqual([ANA, BEN]);
    await vi.advanceTimersByTimeAsync(SAVE_END_MS - 1);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toBe(true);
  });

  it('ends a table at once where no book changed since it was last saved', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    sent = [];
    expect(books.end()).toBeNull();
    await vi.advanceTimersByTimeAsync(SAVE_END_MS);
    expect(sent).toEqual([]);
  });

  it('saves as the table ends only the books that changed since they were last saved', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    sent = [];
    words.set(BEN, 'two');
    await books.end();
    expect(savedTo()).toEqual([BEN]);
    expect(wordOf(sent[0]!.book)).toBe('two');
  });

  it('as the table ends, waits for the answer to the save before only for a while, and sends nothing after', async () => {
    const late: ((answer: BookAnswer) => void)[] = [];
    answer = () => new Promise((resolve) => late.push(resolve));
    words.delete(BEN);
    await vi.advanceTimersByTimeAsync(31_000);
    words.set(ANA, 'two');
    const ending = books.end();
    await vi.advanceTimersByTimeAsync(SAVE_END_MS);
    await ending;
    expect(wordsOf(ANA)).toEqual(['one']);
    late[0]?.('taken');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(wordsOf(ANA)).toEqual(['one']);
  });

  it('as Obsidian goes, sends at once a book that needs no read, whole, and nothing after', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    words.set(ANA, 'two');
    books.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(wordsOf(ANA)).toEqual(['one', 'two']);
    expect(notesIn(sent.at(-1)?.book)).toBe(1);
    words.set(BEN, 'two');
    books.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(wordsOf(BEN)).toEqual(['one']);
  });

  it('as Obsidian goes, leaves as last saved a book whose notes would be read', async () => {
    await vi.advanceTimersByTimeAsync(31_000);
    noteRead = false;
    noteChanges = 1;
    words.set(ANA, 'two');
    books.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(wordsOf(ANA)).toEqual(['one']);
  });

  it('as Obsidian goes, leaves as last saved a book whose last save is not answered', async () => {
    const late: ((answer: BookAnswer) => void)[] = [];
    answer = () => new Promise((resolve) => late.push(resolve));
    await vi.advanceTimersByTimeAsync(31_000);
    words.set(ANA, 'two');
    books.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(wordsOf(ANA)).toEqual(['one']);
  });
});
