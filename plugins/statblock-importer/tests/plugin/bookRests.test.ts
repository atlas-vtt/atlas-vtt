import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookRests, KEEP_OPEN_MS, SCREEN_WARM } from '../../src/plugin/bookRests';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The rests of books, with every book that was let rest, in order. */
function rests(): { rests: BookRests; rested: string[] } {
  const rested: string[] = [];
  return { rests: new BookRests((sha256) => rested.push(sha256)), rested };
}

describe('a book\'s PDF worker', () => {
  it('goes once no view has shown the book for a while, and stays while one shows it', () => {
    const { rests: books, rested } = rests();
    const panel = books.hold('a');
    const screen = books.hold('a');
    panel();
    vi.advanceTimersByTime(KEEP_OPEN_MS * 2);
    expect(rested).toEqual([]);
    screen();
    vi.advanceTimersByTime(KEEP_OPEN_MS - 1);
    expect(rested).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(rested).toEqual(['a']);
  });

  it('stays for the DM screen\'s last books however long, and the one shown there longest ago rests in time', () => {
    const { rests: books, rested } = rests();
    const shown = ['a', 'b', 'c'].slice(0, SCREEN_WARM + 1);
    for (const sha256 of shown) {
      books.hold(sha256)();
      books.keepWarm(sha256);
    }
    vi.advanceTimersByTime(KEEP_OPEN_MS * 10);
    expect(rested).toEqual(['a']);
  });

  it('is shown again in time and rests no more, also when it was let go twice', () => {
    const { rests: books, rested } = rests();
    const release = books.hold('a');
    release();
    release();
    vi.advanceTimersByTime(KEEP_OPEN_MS / 2);
    const again = books.hold('a');
    vi.advanceTimersByTime(KEEP_OPEN_MS * 2);
    expect(rested).toEqual([]);
    again();
    books.stop();
    vi.advanceTimersByTime(KEEP_OPEN_MS * 2);
    expect(rested).toEqual([]);
  });

  it('starts no rest once the importer went: neither for a view left as it goes nor for one left or an add ended after', () => {
    const { rests: books, rested } = rests();
    const screen = books.hold('a');
    const late = books.hold('b');
    // Obsidian (1.15) runs a plugin's registered callbacks, the DM screen's removers among them, before its onunload, which stops the rests.
    screen();
    books.stop();
    late();
    books.opened('c');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(KEEP_OPEN_MS * 2);
    expect(rested).toEqual([]);
  });
});
