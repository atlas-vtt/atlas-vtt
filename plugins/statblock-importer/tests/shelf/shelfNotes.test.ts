import { describe, expect, it } from 'vitest';
import { noteWords } from '../../src/read/noteHits';
import { ShelfNotes, withNoteHits } from '../../src/shelf/shelfNotes';
import type { ShelfBookResult } from '../../src/shelf/shelfSearch';
import { notedHighlight, recordsStandIn } from '../support/shelfRecords';

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe('the notes of the books searched', () => {
  it('reads each book\'s record once, however often it is searched, and finds what it holds without reading it again', async () => {
    const stand = recordsStandIn(new Map([['a', [notedHighlight('h', 2, 'Silver for the ferry')]], ['b', []]]));
    const notes = new ShelfNotes(stand.records);
    const told: number[] = [];
    notes.subscribe(() => told.push(notes.getSnapshot()));
    notes.read(['a', 'b']);
    expect([notes.loading, notes.hits('a', noteWords('silver'))]).toEqual([true, []]);
    await tick();
    notes.read(['a', 'b']);
    notes.read(['b', 'a']);
    expect([stand.reads, notes.loading, notes.hits('a', noteWords('silver')).map((hit) => [hit.id, hit.page]), notes.hits('a', noteWords('copper')), told.length > 0]).toEqual([['a', 'b'], false, [['h', 2]], [], true]);
  });

  it('takes a record as it is written, a note just typed found at once, and never reads over what was written meanwhile', async () => {
    const stand = recordsStandIn(new Map([['a', [notedHighlight('old', 0, 'Silver once')]]]));
    const notes = new ShelfNotes(stand.records);
    notes.read(['a']);
    stand.write('a', [notedHighlight('new', 4, 'Copper now')]);
    await tick();
    expect([notes.hits('a', noteWords('copper')).map((hit) => hit.id), notes.hits('a', noteWords('silver'))]).toEqual([['new'], []]);
    const before = notes.getSnapshot();
    const same = [notedHighlight('new', 4, 'Copper now')];
    stand.write('a', same);
    stand.write('a', same);
    expect(notes.getSnapshot()).toBe(before + 1);
    stand.write('c', [notedHighlight('c', 0, 'Copper too')]);
    expect([notes.hits('c', noteWords('copper')).map((hit) => hit.id), stand.reads]).toEqual([['c'], ['a']]);
  });
});

describe('the books with their notes', () => {
  const book = (sha256: string, title: string, tier: 0 | 1 | 2, count: number): ShelfBookResult => ({ sha256, title, tier, count, top: [], byPage: [], pageLines: new Map(), shown: 0, alike: [], notes: [] });

  it('counts a book\'s notes with its results, lifts a book whose notes hold the search, and adds a book with notes alone by its title', async () => {
    const notes = new ShelfNotes(recordsStandIn(new Map([['near', [notedHighlight('n', 1, 'silver')]], ['alone', [notedHighlight('m', 0, 'silver')]]])).records);
    notes.read(['near', 'alone']);
    await tick();
    const hits = new Map([['near', notes.hits('near', noteWords('silver'))], ['alone', notes.hits('alone', noteWords('silver'))]]);
    const joined = withNoteHits([book('near', 'Near Words', 2, 3), book('text', 'Text Only', 0, 2)], hits, new Map([['alone', 'Notes Alone']]));
    expect(joined.map((each) => [each.sha256, each.title, each.tier, each.count, each.notes.map((hit) => hit.id)])).toEqual([
      ['near', 'Near Words', 1, 4, ['n']], ['text', 'Text Only', 0, 2, []], ['alone', 'Notes Alone', 1, 1, ['m']],
    ]);
  });
});
