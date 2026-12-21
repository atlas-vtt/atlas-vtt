import { describe, expect, it } from 'vitest';
import { notedHighlights, noteHits, noteLine, noteWords } from '../../src/read/noteHits';
import { notedHighlight } from '../support/shelfRecords';

/** A hit's line as the row reads it, each word found set apart in brackets. */
const line = (parts: readonly { readonly text: string; readonly match: boolean }[]): string => parts.map((part) => (part.match ? `[${part.text}]` : part.text)).join('');

describe('the notes the book\'s search finds', () => {
  it('keeps the highlights with a note or a name, by page and down each page, their notes read without Markdown', () => {
    const noted = notedHighlights([
      notedHighlight('low', 3, '**Silver** for the ferry', { top: 400 }),
      { ...notedHighlight('bare', 1, ''), note: undefined } as never,
      notedHighlight('high', 3, '', { name: 'Ferry toll', top: 120 }),
      notedHighlight('first', 0, '- [x] ask the [[Warden|warden]]'),
    ]);
    expect(noted.map((each) => [each.id, each.page, each.note, each.name])).toEqual([
      ['first', 0, 'ask the warden', null], ['high', 3, '', 'Ferry toll'], ['low', 3, 'Silver for the ferry', null],
    ]);
  });

  it('finds a highlight whose note or name holds every word, regardless of case and accents, and marks them in the note', () => {
    const noted = notedHighlights([
      notedHighlight('coins', 2, 'The ferryman wants silver coins, not copper.', { text: 'Pay the toll' }),
      notedHighlight('named', 4, 'Bring rope.', { name: 'Silver ferry', text: 'The crossing' }),
      notedHighlight('none', 5, 'Only copper here.'),
    ]);
    const hits = noteHits(noted, noteWords('SILVER Fërry'));
    expect(hits.map((hit) => [hit.id, hit.page, line(noteLine(hit)), hit.passage])).toEqual([
      ['coins', 2, 'The [ferry]man wants [silver] coins, not copper.', 'Pay the toll'],
      // Its note holds neither word: its name, which holds both, is its line, and its text says which highlight it is.
      ['named', 4, '[Silver] [ferry]', 'The crossing'],
    ]);
    expect(noteHits(noted, noteWords('silver copper')).map((hit) => hit.id)).toEqual(['coins']);
  });

  it('shows a match far into a note from a little before it, the cut marked, and its highlight by its name where it has one', () => {
    const note = `${'The road runs on and on past the mill. '.repeat(4)}At the bridge the toll is paid in silver.`;
    const [hit] = noteHits(notedHighlights([notedHighlight('long', 0, note, { name: 'Bridge' })]), noteWords('silver'));
    expect([line(hit ? noteLine(hit) : []), hit?.passage]).toEqual(['…the toll is paid in [silver].', 'Bridge']);
  });

  it('keeps a quoted phrase whole and finds nothing for a query too short to search', () => {
    const noted = notedHighlights([notedHighlight('a', 0, 'A fire giant sleeps here.'), notedHighlight('b', 1, 'The giant fears fire.')]);
    expect(noteHits(noted, noteWords('"fire giant"')).map((hit) => [hit.id, line(noteLine(hit))])).toEqual([['a', 'A [fire giant] sleeps here.']]);
    expect([noteWords('f'), noteHits(noted, noteWords(' '))]).toEqual([[], []]);
  });
});
