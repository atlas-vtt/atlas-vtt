import { describe, expect, it } from 'vitest';
import { copiedText } from '../../src/read/copiedText';
import type { ReaderLine } from '../../src/read/readerTypes';

/** Text copied from a page reads as text: paragraphs, not lines, on invented lines of 10-point type, 6 points a character. */

interface Set {
  readonly text: string;
  readonly x?: number;
  readonly y: number;
  /** Characters after which a column's gap of 40 points stands. */
  readonly gapAfter?: number;
}

function page(...sets: Set[]): { lines: ReaderLine[]; length: number } {
  let first = 0;
  const lines = sets.map(({ text, x = 50, y, gapAfter }): ReaderLine => {
    const boxes = [...text].flatMap((_, at) => {
      const left = x + at * 6 + (gapAfter !== undefined && at > gapAfter ? 40 : 0);
      return [left, y, left + 6, y + 10];
    });
    const line = { text, first, boxes, box: [x, y, boxes.at(-2) ?? x, y + 10] as const, dir: [1, 0] as const };
    first += text.length;
    return line;
  });
  return { lines, length: first };
}

const copied = (...sets: Set[]): string => {
  const { lines, length } = page(...sets);
  return copiedText({ lines }, 0, length);
};

describe('text copied from a page', () => {
  it('joins a paragraph\'s lines with spaces and a word broken at a line\'s end, and keeps a compound\'s hyphen', () => {
    expect(copied(
      { text: 'The hag keeps her lair where the fen meets the old', y: 100 },
      { text: 'road, and she trades in secrets with any who dare to', y: 112 },
      { text: 'ask; her price is a memory, never gold. A Mire-', y: 124 },
      { text: 'Folk guide leads the way through the reeds, step-', y: 136 },
      { text: 'ping only where the moss is dark and the water still.', y: 148 },
    )).toBe('The hag keeps her lair where the fen meets the old road, and she trades in secrets with any who dare to ask; her price is a memory, never gold. A Mire-Folk guide leads the way through the reeds, stepping only where the moss is dark and the water still.');
  });

  it('keeps paragraphs apart by one blank line where the next stands lower or is indented', () => {
    expect(copied(
      { text: 'The first paragraph runs across the whole column of', y: 100 },
      { text: 'the page and ends here.', y: 112 },
      { text: 'The second stands lower, as a paragraph set apart.', y: 132 },
      { text: 'It goes on here, then ends short.', y: 144 },
      { text: 'The third is indented, as a paragraph that is not.', x: 62, y: 156 },
    )).toBe('The first paragraph runs across the whole column of the page and ends here.\n\nThe second stands lower, as a paragraph set apart. It goes on here, then ends short.\n\nThe third is indented, as a paragraph that is not.');
  });

  it('breaks the line after one that ends short of its column, where the next line\'s first word would have fitted', () => {
    expect(copied(
      { text: 'The keeper of the toll bridge asks a silver coin or a song', y: 100 },
      { text: 'from every traveller.', y: 112 },
      { text: 'Toll: 1 silver piece.', y: 124 },
      { text: 'Tally kept on the bridge post, never wiped clean of old debts.', y: 136 },
    )).toBe('The keeper of the toll bridge asks a silver coin or a song from every traveller.\nToll: 1 silver piece.\nTally kept on the bridge post, never wiped clean of old debts.');
  });

  it('keeps a list\'s items, a heading and a table\'s rows on lines of their own, a column\'s gap as a tab', () => {
    expect(copied(
      { text: 'Treasure', y: 100 },
      { text: '• a silver key, cold to the touch and older than it looks', y: 112 },
      { text: '• a map of the barrows', y: 124 },
      { text: '1. Cross at dusk.', y: 136 },
      { text: 'Armor 12Speed 30 ft.', y: 148, gapAfter: 7 },
      { text: 'Hit points 22Morale 8', y: 160, gapAfter: 12 },
    )).toBe('Treasure\n• a silver key, cold to the touch and older than it looks\n• a map of the barrows\n1. Cross at dusk.\nArmor 12\tSpeed 30 ft.\nHit points 22\tMorale 8');
  });

  it('sets a table\'s cells, kept as lines of their own, in rows by tabs', () => {
    expect(copied(
      { text: 'd6', y: 100 },
      { text: 'Room', x: 120, y: 100 },
      { text: '1', y: 112 },
      { text: 'Monster', x: 120, y: 112 },
      { text: '2-3', y: 124 },
      { text: 'Lore', x: 120, y: 124 },
    )).toBe('d6\tRoom\n1\tMonster\n2-3\tLore');
  });

  it('takes ligatures apart and drops the space a wide one leaves in a word, makes odd spaces plain and drops zero-width marks', () => {
    expect(copied({ text: 'The \ufb01rst \ufb02 ame\u00a0burns\u200b \ufb00', y: 100 })).toBe('The first flame burns ff');
  });

  it('drops a space whose box lies within the glyph before it, as a ligature given as its letters leaves one', () => {
    const { lines, length } = page({ text: 'Diffi culty', y: 100 });
    const line = lines[0];
    if (!line) throw new Error('no line');
    // "ffi" drawn as one glyph: the last two letters have no width, at its end; the space lies inside it.
    const boxes = [...line.boxes];
    boxes.splice(12, 12, 68, 100, 80, 110, 80, 100, 80, 110, 80, 100, 80, 110);
    boxes.splice(20, 4, 72, 100, 76, 110);
    expect(copiedText({ lines: [{ ...line, boxes }] }, 0, length)).toBe('Difficulty');
  });

  it('copies only what is selected, in the selection\'s order', () => {
    const { lines } = page({ text: 'Left column words', y: 100 }, { text: 'Right column words', x: 320, y: 100 });
    expect(copiedText({ lines }, 5, 17)).toBe('column words');
  });
});
