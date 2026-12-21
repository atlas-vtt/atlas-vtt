import { describe, expect, it } from 'vitest';
import { notePlain, noteStart } from '../../src/read/notePreview';
import { searchWords } from '../../src/read/sideSearch';

describe('a note as the side list reads it', () => {
  it('drops the marks of its Markdown and keeps its words, its lines and its links\' names', () => {
    expect(notePlain('## Barrow\n\n- the **ferryman** lies\n- [ ] ask *her*\n> see [[Mire#Hut|the hut]], [map](https://x.y) and `code`\n1. ==first==')).toBe(
      'Barrow\n• the ferryman lies\nask her\nsee the hut, map and code\n1. first',
    );
  });

  it('keeps a name joined by underscores whole', () => {
    expect(notePlain('the snake_case_name and _this_')).toBe('the snake_case_name and _this_');
  });
});

describe('where a note shown with a search starts', () => {
  const long = `${'The barrow is cold and the wind howls. '.repeat(6)}Only the ferryman knows the way across.`;

  it('starts at its beginning without words, or with a match in its first lines', () => {
    expect([noteStart(long, []), noteStart(long, searchWords('barrow')), noteStart('one\ntwo\nferryman', searchWords('ferryman'))]).toEqual([0, 0, 0]);
  });

  it('starts a few words before a match its first lines do not show, at a word', () => {
    const start = noteStart(long, searchWords('ferryman'));
    const shown = long.slice(start);
    expect([start > 0, shown.startsWith('wind howls. Only the ferryman') || shown.startsWith('howls. Only the ferryman'), long[start - 1]]).toEqual([true, true, ' ']);
  });

  it('starts at the line a match is on, where that line begins close before it', () => {
    const note = 'one\ntwo\nthree\nfour\nOnly the ferryman';
    expect(note.slice(noteStart(note, searchWords('ferryman')))).toBe('Only the ferryman');
  });

  it('starts at the beginning where no word is found in it', () => {
    expect(noteStart(long, searchWords('dragon'))).toBe(0);
  });
});
