import { describe, expect, it } from 'vitest';
import { newReaderRecord, parseReaderRecord, readerFile, readerReducer, type ReaderAction } from '../../src/read/readerRecord';
import type { Highlight, ReaderRecord } from '../../src/read/readerTypes';
import { bookPdf } from '../scanJob/scanFixtures';

const PDF = bookPdf('f00d', 'Book.pdf', 12);
const older: Highlight = { id: 'old', page: 2, rects: [[10, 100, 200, 112], [10, 114, 200, 126]], text: 'two lines', color: 'yellow', createdAt: 1 };

function recordWith(...highlights: Highlight[]): ReaderRecord {
  return { ...newReaderRecord(PDF), highlights };
}

const after = (record: ReaderRecord, ...actions: ReaderAction[]): ReaderRecord => actions.reduce(readerReducer, record);
const notes = (record: ReaderRecord): Record<string, string | undefined> => Object.fromEntries(record.highlights.map((each) => [each.id, each.note]));

describe('a highlight\'s note', () => {
  it('is kept as typed, Markdown and all, and taken away by a note of blanks', () => {
    const typed = '## Lair\n\n- cold\n- **dark**\n';
    const noted = after(recordWith(older), { type: 'noteHighlight', id: 'old', note: typed });
    const cleared = after(noted, { type: 'noteHighlight', id: 'old', note: ' \n\t ' });
    expect([noted.highlights[0]?.note, 'note' in (cleared.highlights[0] ?? {})]).toEqual([typed, false]);
  });

  it('is written to the record\'s file and read back from it, and a note of blanks or no text is none', () => {
    const noted = after(recordWith(older), { type: 'noteHighlight', id: 'old', note: '1. first\n2. second' });
    const text = JSON.stringify(readerFile(noted));
    const odd = JSON.parse(text) as { highlights: Record<string, unknown>[] };
    const blank = JSON.stringify({ ...odd, highlights: [{ ...odd.highlights[0], note: '   ' }, { ...odd.highlights[0], id: 'other', note: 42 }] });
    expect([parseReaderRecord(text, 'f00d')?.highlights[0]?.note, parseReaderRecord(blank, 'f00d')?.highlights.map((each) => 'note' in each)]).toEqual(['1. first\n2. second', [false, false]]);
  });

  it('stays with the first stretch an older highlight keeps where a newer one takes part of it, and goes with no other', () => {
    const noted = after(recordWith(older), { type: 'noteHighlight', id: 'old', note: 'Kept' });
    const newer: Highlight = { id: 'new', page: 2, rects: [[60, 100, 120, 112]], text: 'part', color: 'blue', createdAt: 2 };
    const split = after(noted, { type: 'highlight', highlight: newer, over: [{ id: 'old', pieces: [{ rects: [[10, 100, 60, 112]], text: 'two' }, { rects: [[120, 100, 200, 112], [10, 114, 200, 126]], text: 'lines' }] }] });
    expect(split.highlights.map((each) => [each.id.startsWith('new-') ? 'piece' : each.id, each.note])).toEqual([['old', 'Kept'], ['piece', undefined], ['new', undefined]]);
  });

  it('goes to the newer highlight where that one takes all of the older, after its own', () => {
    const second: Highlight = { ...older, id: 'second', rects: [[10, 128, 200, 140]], createdAt: 2 };
    const noted = after(recordWith(older, second), { type: 'noteHighlight', id: 'old', note: 'First' }, { type: 'noteHighlight', id: 'second', note: 'Second' });
    const whole: Highlight = { id: 'whole', page: 2, rects: [[10, 100, 200, 140]], text: 'all', color: 'green', createdAt: 3, note: 'Own' };
    const covered = after(noted, { type: 'highlight', highlight: whole, over: [{ id: 'old', pieces: [] }, { id: 'second', pieces: [] }] });
    expect(notes(covered)).toEqual({ whole: 'Own\n\nFirst\n\nSecond' });
  });

  it('comes back with its highlight once that is made again as it was, after its removal', () => {
    const noted = after(recordWith(older), { type: 'noteHighlight', id: 'old', note: 'Back' });
    const kept = noted.highlights[0];
    if (!kept) throw new Error('no highlight');
    const back = after(noted, { type: 'unhighlight', id: 'old' }, { type: 'highlight', highlight: kept });
    expect(notes(back)).toEqual({ old: 'Back' });
  });
});
