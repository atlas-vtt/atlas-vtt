import { beforeAll, describe, expect, it, vi } from 'vitest';
import { openReaderRecord } from '../../src/read/readerFiles';
import { draftReadingOf, newReaderRecord, parseReaderRecord, readerReducer } from '../../src/read/readerRecord';
import type { Highlight, ReaderRecord } from '../../src/read/readerTypes';
import { bookPdf, memoryAdapter } from '../scanJob/scanFixtures';
import { DRAFTS, READER, storeOn } from '../scanJob/scanJobFixtures';

const SHA = 'f00d'.repeat(16);

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const pdf = bookPdf(SHA, 'Deep Dwellers.pdf', 8);

function highlight(id: string, page = 2): Highlight {
  return { id, page, rects: [[72, 100, 300, 112]], text: 'Open the gate', color: 'yellow', createdAt: 1 };
}

function record(): ReaderRecord {
  return [
    { type: 'view', page: 3 } as const,
    { type: 'toggleBookmark', page: 5 } as const,
    { type: 'toggleBookmark', page: 1 } as const,
    { type: 'highlight', highlight: highlight('h1') } as const,
    { type: 'highlight', highlight: highlight('h2', 4) } as const,
    { type: 'recolor', id: 'h2', color: 'pink' } as const,
  ].reduce(readerReducer, newReaderRecord(pdf));
}

describe('a book\'s reader record', () => {
  it('opens a new book at its first page, also with the page and bookmarks a draft kept', () => {
    expect(newReaderRecord(pdf)).toEqual({ version: 1, pdf, page: 0, bookmarks: [], bookmarkNames: {}, highlights: [] });
    expect(newReaderRecord(pdf, { page: 4, bookmarks: [2] })).toMatchObject({ page: 4, bookmarks: [2] });
  });

  it('keeps the page, bookmarks in order and highlights with their colours', () => {
    const kept = record();
    expect(kept).toMatchObject({ page: 3, bookmarks: [1, 5] });
    expect(kept.highlights.map((each) => [each.id, each.color])).toEqual([['h1', 'yellow'], ['h2', 'pink']]);
    expect(readerReducer(kept, { type: 'unhighlight', id: 'h1' }).highlights.map((each) => each.id)).toEqual(['h2']);
  });

  it('names a marked page, renames it, and drops the name with an empty one or with the bookmark', () => {
    const named = readerReducer(record(), { type: 'nameBookmark', page: 5, name: '  The  gate ' });
    expect(named.bookmarkNames).toEqual({ 5: 'The gate' });
    expect(readerReducer(named, { type: 'nameBookmark', page: 5, name: 'Gatehouse' }).bookmarkNames).toEqual({ 5: 'Gatehouse' });
    expect(readerReducer(named, { type: 'nameBookmark', page: 5, name: ' ' }).bookmarkNames).toEqual({});
    expect(readerReducer(named, { type: 'nameBookmark', page: 2, name: 'Not marked' })).toBe(named);
    const gone = readerReducer(named, { type: 'toggleBookmark', page: 5 });
    expect([gone.bookmarks, gone.bookmarkNames]).toEqual([[1], {}]);
    expect(readerReducer(gone, { type: 'toggleBookmark', page: 5 }).bookmarkNames).toEqual({});
  });

  it('reads its bookmarks\' names back, and a record written before bookmarks had names', () => {
    const named = readerReducer(record(), { type: 'nameBookmark', page: 1, name: 'Map' });
    expect(parseReaderRecord(JSON.stringify(named), SHA)?.bookmarkNames).toEqual({ 1: 'Map' });
    const { bookmarkNames: _names, ...before } = named;
    expect(parseReaderRecord(JSON.stringify(before), SHA)).toEqual({ ...named, bookmarkNames: {} });
    expect(parseReaderRecord(JSON.stringify({ ...named, bookmarkNames: { 1: 4, 3: 'Not marked' } }), SHA)?.bookmarkNames).toEqual({});
  });

  it('names a highlight, renames it, and an empty name leaves it listed by its text; a name is read back as it is kept', () => {
    const named = readerReducer(record(), { type: 'nameHighlight', id: 'h1', name: '  The  gate ' });
    expect(named.highlights.map((each) => each.name)).toEqual(['The gate', undefined]);
    expect(readerReducer(named, { type: 'nameHighlight', id: 'h1', name: 'The gate' })).toBe(named);
    expect(readerReducer(named, { type: 'nameHighlight', id: 'nobody', name: 'x' })).toBe(named);
    const bare = readerReducer(named, { type: 'nameHighlight', id: 'h1', name: ' ' });
    expect('name' in (bare.highlights[0] ?? {})).toBe(false);
    expect(parseReaderRecord(JSON.stringify(named), SHA)).toEqual(named);
    const raw = JSON.parse(JSON.stringify(named)) as { highlights: Record<string, unknown>[] };
    raw.highlights[0]!.name = 7;
    raw.highlights[1]!.name = `  ${'x'.repeat(300)}`;
    expect(parseReaderRecord(JSON.stringify(raw), SHA)?.highlights.map((each) => each.name?.length)).toEqual([undefined, 120]);
  });

  it('highlights a text once: a new highlight takes what it shares with older ones, which keep what is left of them', () => {
    const named = readerReducer(record(), { type: 'nameHighlight', id: 'h1', name: 'The gate' });
    const piece = (left: number, text: string) => ({ rects: [[left, 100, left + 40, 112] as const], text });
    // h1 is covered whole and goes; h2 keeps two stretches: the first under its id, the second a highlight of its own.
    const next = readerReducer(named, { type: 'highlight', highlight: highlight('h3'), over: [{ id: 'h1', pieces: [] }, { id: 'h2', pieces: [piece(72, 'Open'), piece(200, 'gate')] }] });
    expect(next.highlights.map((each) => [each.id, each.text, each.color])).toEqual([['h2', 'Open', 'pink'], ['h3-1', 'gate', 'pink'], ['h3', 'Open the gate', 'yellow']]);
    // A highlight split in two keeps its name on its first stretch only.
    const split = readerReducer(named, { type: 'highlight', highlight: highlight('h3'), over: [{ id: 'h1', pieces: [piece(72, 'Open'), piece(200, 'gate')] }] });
    expect(split.highlights.map((each) => [each.id, each.name])).toEqual([['h1', 'The gate'], ['h3-1', undefined], ['h2', undefined], ['h3', undefined]]);
    // Its first stretch split again: every highlight still has an id of its own, also where two are split by one.
    const again = readerReducer(split, { type: 'highlight', highlight: highlight('h4'), over: [{ id: 'h1', pieces: [piece(72, 'Op'), piece(100, 'n')] }, { id: 'h2', pieces: [piece(72, 'a'), piece(100, 'b')] }] });
    const ids = again.highlights.map((each) => each.id);
    expect([ids, new Set(ids).size]).toEqual([['h1', 'h4-1', 'h3-1', 'h2', 'h4-2', 'h3', 'h4'], 7]);
    // Without anything shared the others stay the very objects they were.
    const beside = readerReducer(named, { type: 'highlight', highlight: highlight('h3'), over: [] });
    expect(beside.highlights.slice(0, 2)).toEqual(named.highlights);
  });

  it('takes no page, bookmark or highlight beyond the book, and no highlight twice', () => {
    const kept = record();
    expect(readerReducer(kept, { type: 'view', page: 8 })).toBe(kept);
    expect(readerReducer(kept, { type: 'toggleBookmark', page: -1 })).toBe(kept);
    expect(readerReducer(kept, { type: 'highlight', highlight: highlight('h3', 9) })).toBe(kept);
    expect(readerReducer(kept, { type: 'highlight', highlight: highlight('h1') })).toBe(kept);
    expect(readerReducer(kept, { type: 'highlight', highlight: { ...highlight('h4'), rects: [] } })).toBe(kept);
  });

  it('is read back as it was written', () => {
    const kept = readerReducer(record(), { type: 'toggleBookmark', page: 2 });
    expect(parseReaderRecord(JSON.stringify(kept), SHA)).toEqual(kept);
  });

  it('is read as untrusted data: a broken highlight goes, a wrong page falls back, what it no longer keeps is left, another book\'s record is none', () => {
    const raw = JSON.parse(JSON.stringify(record())) as Record<string, unknown> & { highlights: Record<string, unknown>[] };
    raw.highlights.push({ ...highlight('bad'), color: 'orange' }, { ...highlight('bad2'), rects: [[1, 2]] });
    raw.page = 99;
    raw.tab = 'extract';
    const read = parseReaderRecord(JSON.stringify(raw), SHA);
    expect(read).toMatchObject({ page: 0, highlights: [{ id: 'h1' }, { id: 'h2' }] });
    expect(read).not.toHaveProperty('tab');
    expect(parseReaderRecord(JSON.stringify(raw), 'beef')).toBeNull();
    expect(parseReaderRecord('{', SHA)).toBeNull();
  });

  it('reads the page and bookmarks a draft kept', () => {
    expect(draftReadingOf(JSON.stringify({ version: 1, lastPage: 4, bookmarks: [6, 2, 2, 40] }), 8)).toEqual({ page: 4, bookmarks: [2, 6] });
    expect(draftReadingOf(JSON.stringify({ version: 1 }), 8)).toEqual({ page: 0, bookmarks: [] });
    expect(draftReadingOf('not json', 8)).toBeNull();
  });

  it('persists page tone and PDF layer overrides while keeping unknown fields intact', () => {
    const base = newReaderRecord(pdf);
    const dark = readerReducer(base, { type: 'tone', tone: 'dark' });
    expect(dark.tone).toBe('dark');
    expect(readerReducer(dark, { type: 'tone', tone: 'dark' })).toBe(dark);
    const sepia = readerReducer(dark, { type: 'tone', tone: 'sepia' });
    expect(sepia.tone).toBe('sepia');
    const paper = readerReducer(sepia, { type: 'tone', tone: 'paper' });
    expect('tone' in paper).toBe(false);

    const layered = readerReducer(dark, { type: 'layers', layers: { Background: false, 'GM Notes': true, '': false } });
    expect(layered.layers).toEqual({ Background: false, 'GM Notes': true });
    expect(readerReducer(layered, { type: 'layers', layers: { Background: false, 'GM Notes': true } })).toBe(layered);
    const cleared = readerReducer(layered, { type: 'layers', layers: {} });
    expect('layers' in cleared).toBe(false);

    const raw = { ...layered, futureFlag: 42 };
    const parsed = parseReaderRecord(JSON.stringify(raw), SHA);
    expect(parsed).toMatchObject({ tone: 'dark', layers: { Background: false, 'GM Notes': true }, unknown: { futureFlag: 42 } });
    const bad = parseReaderRecord(JSON.stringify({ ...base, tone: 'neon', layers: { Good: false, Bad: 'yes', ' ': true } }), SHA);
    expect(bad?.tone).toBeUndefined();
    expect(bad?.layers).toEqual({ Good: false });
  });

  it('persists margin crop preferences (auto and clamped custom), omits off, and preserves unknown fields', () => {
    const base = newReaderRecord(pdf);
    const auto = readerReducer(base, { type: 'crop', crop: { mode: 'auto' } });
    expect(auto.crop).toEqual({ mode: 'auto' });
    expect(readerReducer(auto, { type: 'crop', crop: { mode: 'auto' } })).toBe(auto);

    const custom = readerReducer(auto, { type: 'crop', crop: { mode: 'custom', x: 0.4, y: 0.08 } });
    expect(custom.crop).toEqual({ mode: 'custom', x: 0.25, y: 0.08 });
    expect(readerReducer(custom, { type: 'crop', crop: { mode: 'custom', x: 0.25, y: 0.08 } })).toBe(custom);

    const off = readerReducer(custom, { type: 'crop', crop: { mode: 'off' } });
    expect('crop' in off).toBe(false);
    expect(readerReducer(off, { type: 'crop', crop: { mode: 'off' } })).toBe(off);

    const parsedAuto = parseReaderRecord(JSON.stringify({ ...auto, futureCropMeta: 'keep' }), SHA);
    expect(parsedAuto).toMatchObject({ crop: { mode: 'auto' }, unknown: { futureCropMeta: 'keep' } });
    const parsedCustom = parseReaderRecord(JSON.stringify(custom), SHA);
    expect(parsedCustom?.crop).toEqual({ mode: 'custom', x: 0.25, y: 0.08 });
    const parsedBad = parseReaderRecord(JSON.stringify({ ...base, crop: { mode: 'custom', x: 'wide', y: 0.1 } }), SHA);
    expect(parsedBad?.crop).toBeUndefined();
  });

  it('keeps the first page beside the second where asked, writes nothing where it stands alone, and reads only a yes back', () => {
    const base = newReaderRecord(pdf);
    const paired = readerReducer(base, { type: 'firstPagePaired', firstPagePaired: true });
    expect(paired.firstPagePaired).toBe(true);
    expect(readerReducer(paired, { type: 'firstPagePaired', firstPagePaired: true })).toBe(paired);
    expect(readerReducer(base, { type: 'firstPagePaired', firstPagePaired: false })).toBe(base);
    expect('firstPagePaired' in readerReducer(paired, { type: 'firstPagePaired', firstPagePaired: false })).toBe(false);

    expect(parseReaderRecord(JSON.stringify(paired), SHA)).toEqual(paired);
    for (const odd of [false, 'yes', 1]) {
      const read = parseReaderRecord(JSON.stringify({ ...base, firstPagePaired: odd }), SHA);
      expect(read).not.toHaveProperty('firstPagePaired');
      expect(read).not.toHaveProperty('unknown');
    }
  });
});

describe('a book\'s reader record opened', () => {
  it('takes the book\'s page and bookmarks from its draft once, and writes its record then', async () => {
    const disk = memoryAdapter();
    const books = storeOn(disk);
    await disk.write(`${DRAFTS}/${SHA}.json`, JSON.stringify({ version: 1, lastPage: 6, bookmarks: [3] }));
    const opened = await openReaderRecord(books, pdf);
    expect(opened).toMatchObject({ page: 6, bookmarks: [3], highlights: [] });
    expect(parseReaderRecord(disk.files.get(`${READER}/${SHA}.json`) ?? '', SHA)).toEqual(opened);
    // The draft is no longer read once the book has its record.
    await disk.write(`${DRAFTS}/${SHA}.json`, JSON.stringify({ version: 1, lastPage: 1, bookmarks: [] }));
    await books.readers.write(readerReducer(opened, { type: 'view', page: 2 }));
    expect(await openReaderRecord(books, pdf)).toMatchObject({ page: 2, bookmarks: [3] });
  });

  it('opens a new book at its first page, which the library lists then', async () => {
    const books = storeOn();
    expect((await openReaderRecord(books, pdf)).page).toBe(0);
    expect([...books.getSnapshot().keys()]).toEqual([SHA]);
  });
});
