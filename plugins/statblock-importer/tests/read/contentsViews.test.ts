import { describe, expect, it } from 'vitest';
import { ALL_CONTENTS, contentsChoices, contentsOf, PAGES_CONTENTS, resolveContentsView } from '../../src/read/contentsViews';
import type { OutlineEntry } from '../../src/source/pdfTypes';

const entry = (title: string, page: number | null, children: readonly OutlineEntry[] = []): OutlineEntry => ({ title, page, top: null, children });
const names = (entries: readonly OutlineEntry[]): string[] => entries.flatMap((each) => [each.title, ...names(each.children)]);

const WILDS = entry('The Wilds', 3, [entry('Marsh', 3), entry('Fen', 4)]);
const CAVES = entry('The Caves', 8, [entry('Deeps', 12)]);
const BY_DANGER = entry('Lairs by danger', null, [entry('Deeps', 12), entry('Fen', 4)]);

describe('what the contents list can show of an outline', () => {
  it('is all of the book\'s own entries, without its lists that name earlier pages again', () => {
    expect(names(contentsOf([WILDS, CAVES, BY_DANGER], ALL_CONTENTS))).toEqual(['The Wilds', 'Marsh', 'Fen', 'The Caves', 'Deeps']);
    expect(contentsOf([WILDS, CAVES], ALL_CONTENTS)).toEqual([WILDS, CAVES]);
  });

  it('is its chapters alone, and under a book that is one entry the entries of that one', () => {
    expect(names(contentsOf([WILDS, CAVES, BY_DANGER], { kind: 'chapters' }))).toEqual(['The Wilds', 'The Caves']);
    expect(names(contentsOf([entry('Book', 0, [WILDS, CAVES])], { kind: 'chapters' }))).toEqual(['The Wilds', 'The Caves']);
  });

  it('is one of its own lists, and the book\'s own entries for a list it has not', () => {
    expect(names(contentsOf([WILDS, CAVES, BY_DANGER], { kind: 'index', at: 2 }))).toEqual(['Deeps', 'Fen']);
    expect(names(contentsOf([WILDS, CAVES, BY_DANGER], { kind: 'index', at: 1 }))).toEqual(['The Wilds', 'Marsh', 'Fen', 'The Caves', 'Deeps']);
  });

  it('returns no outline entries when showing page thumbnails', () => {
    expect(contentsOf([WILDS, CAVES], PAGES_CONTENTS)).toEqual([]);
  });

  it('offers the chapters where they are fewer than all, and each list by the book\'s name for it', () => {
    expect(contentsChoices([WILDS, CAVES, BY_DANGER])).toEqual({ outline: true, chapters: true, indexes: [{ at: 2, title: 'Lairs by danger' }] });
    expect(contentsChoices([entry('Asp', 3), entry('Bat', 4)])).toEqual({ outline: true, chapters: false, indexes: [] });
    expect(contentsChoices([])).toEqual({ outline: false, chapters: false, indexes: [] });
  });

  it('resolves the active contents view for books with and without an outline', () => {
    expect(resolveContentsView([], null)).toEqual(PAGES_CONTENTS);
    expect(resolveContentsView([], ALL_CONTENTS)).toEqual(PAGES_CONTENTS);
    expect(resolveContentsView([WILDS, CAVES], null)).toEqual(ALL_CONTENTS);
    expect(resolveContentsView([WILDS, CAVES], PAGES_CONTENTS)).toEqual(PAGES_CONTENTS);
    expect(resolveContentsView([WILDS, CAVES, BY_DANGER], { kind: 'index', at: 2 })).toEqual({ kind: 'index', at: 2 });
    expect(resolveContentsView([WILDS, CAVES, BY_DANGER], { kind: 'index', at: 9 })).toEqual(ALL_CONTENTS);
    expect(resolveContentsView([entry('Asp', 3)], { kind: 'chapters' })).toEqual(ALL_CONTENTS);
  });
});
