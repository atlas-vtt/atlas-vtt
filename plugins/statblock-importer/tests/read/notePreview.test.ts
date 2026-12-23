import { describe, expect, it } from 'vitest';
import { charsPerLine, notePlain, noteStart, noteWindow, visualLines } from '../../src/read/notePreview';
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

  it('starts at the best match, not at the first stray word of the query', () => {
    const note = `I write this. ${'The barrow is cold and the wind howls. '.repeat(6)}I really like this note taking.`;
    expect(note.slice(noteStart(note, searchWords('i really like this note taking')))).toContain('I really like this note taking.');
  });
});

describe('the lines a note takes', () => {
  it('counts each of its own lines, wrapped where it runs past a line\'s characters', () => {
    expect([visualLines('abcdefghij', 4), visualLines('ab\n\ncd', 4), visualLines('', 4)]).toEqual([3, 3, 1]);
  });

  it('works out about how many characters a line holds from the lines a text was seen to take', () => {
    const text = 'x'.repeat(95);
    expect([charsPerLine(text, 4), visualLines(text, charsPerLine(text, 4))]).toEqual([24, 4]);
  });
});

describe('the window a long note shows around what a search found', () => {
  const lines = Array.from({ length: 30 }, (_, at) => `Line ${at + 1} of the barrow's long record.`);
  const note = [...lines.slice(0, 20), 'Only the ferryman knows the way across the mire.', ...lines.slice(20)].join('\n');

  it('shows all of a note that takes no more than twelve lines, and all where its width is not known yet', () => {
    const short = lines.slice(0, 12).join('\n');
    expect([noteWindow(short, searchWords('ferryman'), 60), noteWindow(note, searchWords('ferryman'), null), noteWindow(note, [], 60)]).toEqual([null, null, null]);
  });

  it('cuts a long one to a few lines around the best match, from the line before it, at words', () => {
    const window = noteWindow(note, searchWords('ferryman knows'), 60);
    const shown = window ? note.slice(window.start, window.end) : '';
    expect([
      shown.startsWith('Line 20 of'), window !== null && window.end < note.length, shown.includes('Only the ferryman knows the way'),
      visualLines(shown, 60) <= 8, /^\S/u.test(shown) && /\S$/u.test(shown), note[(window?.start ?? 1) - 1] === '\n' || note[(window?.start ?? 1) - 1] === ' ',
    ]).toEqual([true, true, true, true, true, true]);
  });

  it('fills its lines from before the match where the note ends soon after it', () => {
    const late = [...lines, 'Only the ferryman knows.'].join('\n');
    const window = noteWindow(late, searchWords('ferryman'), 60);
    expect([window?.end, visualLines(late.slice(window?.start ?? 0, window?.end), 60)]).toEqual([late.length, 8]);
  });

  it('windows a long note whose lines do not wrap at all', () => {
    const window = noteWindow(note, searchWords('ferryman'), Infinity);
    const shown = window ? note.slice(window.start, window.end) : '';
    expect([shown.startsWith('Line 20 of'), shown.includes('Only the ferryman'), visualLines(shown, Infinity)]).toEqual([true, true, 8]);
  });
});
