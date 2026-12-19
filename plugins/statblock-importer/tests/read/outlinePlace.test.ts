import { describe, expect, it } from 'vitest';
import { currentEntry, type OutlinePlace } from '../../src/read/outlinePlace';

/** Wilds begins on page 3 with Marsh on the same page and Fen on the next; Caves on 8; an entry that leads nowhere; Deeps on 12. */
const OUTLINE: readonly OutlinePlace[] = [
  { key: 'wilds', page: 3 }, { key: 'marsh', page: 3 }, { key: 'fen', page: 4 }, { key: 'caves', page: 8 }, { key: 'lost', page: null }, { key: 'deeps', page: 12 },
];

describe('the entry of the contents a reader is at', () => {
  it('is none before the book\'s first entry', () => {
    expect([currentEntry(OUTLINE, [0], null), currentEntry(OUTLINE, [1, 2], null), currentEntry(OUTLINE, [], null)]).toEqual([null, null, null]);
  });

  it('is the first entry that begins on the pages shown: on the earliest page, the first of several in the outline', () => {
    expect([currentEntry(OUTLINE, [3, 4], null), currentEntry(OUTLINE, [3], null), currentEntry(OUTLINE, [4], null), currentEntry(OUTLINE, [7, 8], null)]).toEqual(['wilds', 'wilds', 'fen', 'caves']);
  });

  it('is the entry pressed while its page is shown, on the right page of two and among several of one page', () => {
    expect([currentEntry(OUTLINE, [3, 4], 'fen'), currentEntry(OUTLINE, [3, 4], 'marsh'), currentEntry(OUTLINE, [3], 'marsh')]).toEqual(['fen', 'marsh', 'marsh']);
    expect(currentEntry(OUTLINE, [7, 8], 'fen')).toBe('caves');
  });

  it('is the section the pages lie in where none begins on them: the entry that begins last before them', () => {
    expect([currentEntry(OUTLINE, [5, 6], null), currentEntry(OUTLINE, [9, 10], null), currentEntry(OUTLINE, [13, 14], 'wilds')]).toEqual(['fen', 'caves', 'deeps']);
    // Of several that begin on that page, the last in the outline: the one that runs on.
    expect(currentEntry([{ key: 'wilds', page: 3 }, { key: 'marsh', page: 3 }], [4], null)).toBe('marsh');
  });
});
