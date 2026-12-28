import { describe, expect, it } from 'vitest';
import { noteLines, wordsOf } from '../../../src/app/campaigns/playerNotes/noteText';
import { foundParts } from '../../../src/app/campaigns/playerNotes/noteSearch';

const shape = (body: string): unknown[] => noteLines(body).map(({ kind, rank, depth, parted }) => [kind, rank, depth, parted]);
const pieces = (line: string): unknown => noteLines(line)[0]?.pieces;

describe('a player\'s note as lines', () => {
  it('reads headings, lists in lists, numbers and tasks, and where blank lines part them', () => {
    expect(shape('\n## The ford\nText\n\n- one\n  - under\n    1) deeper\n- [x] done\n- [ ] open')).toEqual([
      ['heading', 2, 0, false], ['para', 0, 0, false], ['bullet', 0, 0, true], ['bullet', 0, 1, false], ['number', 1, 2, false], ['task', 1, 0, false], ['task', 0, 0, false],
    ]);
  });

  it('nests emphasis, and reads none within code, a link or a word', () => {
    expect(pieces('**[[Mill|the mill]] _at_** `a*b*` snake_case_name ~~no~~')).toEqual([
      { text: 'the mill', link: 'Mill', strong: true }, { text: ' ', strong: true }, { text: 'at', strong: true, em: true },
      { text: ' ' }, { text: 'a*b*', code: true }, { text: ' snake_case_name ' }, { text: 'no', strike: true },
    ]);
  });

  it('names what a Markdown link leads to in the vault, and shows a link\'s words wherever it leads', () => {
    expect(pieces('[here](Party/The%20Mill.md) [there](https://example.com)')).toEqual([{ text: 'here', link: 'Party/The Mill' }, { text: ' ' }, { text: 'there', link: 'https://example.com' }]);
  });

  it('reads a line made of open marks at once: 60 such notes froze the window for seconds', () => {
    const body = '*a*'.repeat(150) + '***a '.repeat(310);
    const start = performance.now();
    for (let note = 0; note < 60; note += 1) noteLines(body);
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('leaves tags out and keeps the words around them and a code fence as written', () => {
    expect(wordsOf(noteLines('<b onclick="x()">Bold</b> <u>claim</u> of <DM>\n```js\napp.vault\n```'))).toBe('Bold claim of <DM>\n```js\napp.vault\n```');
  });
});

describe('what a search finds in a text', () => {
  it('finds a word without its accents and in any case, and cuts the text at the right letters', () => {
    expect(foundParts('Der Fährmann, ein fahrmann', 'FAHRMANN')).toEqual([{ text: 'Der ', found: false }, { text: 'Fährmann', found: true }, { text: ', ein ', found: false }, { text: 'fahrmann', found: true }]);
    expect(foundParts('Straße 🐉 Mühle', 'muhle').at(-1)).toEqual({ text: 'Mühle', found: true });
  });

  it('marks nothing for an empty search', () => {
    expect(foundParts('The mill', '  ')).toEqual([{ text: 'The mill', found: false }]);
  });
});
