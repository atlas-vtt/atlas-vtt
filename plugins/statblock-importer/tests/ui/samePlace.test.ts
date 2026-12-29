import { describe, expect, it } from 'vitest';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';
import type { PageWord } from '../../src/ui/scan/book/pointWords';
import { placesOfNumber } from '../../src/ui/scan/book/samePlace';

/** Words on lines ten points high, each letter five points wide. */
const wordsOf = (...lines: string[]): PageWord[] => lines.flatMap((said, line) => {
  let left = 50;
  return said.split(' ').map((text): PageWord => {
    const word: PageWord = { text, line, rect: [left, 100 + 12 * line, left + 5 * text.length, 110 + 12 * line] };
    left += 5 * text.length + 5;
    return word;
  });
});
const statblock = { id: 's', page: 1, rect: [40, 90, 400, 300], fields: {}, read: {} } as unknown as DraftStatblock;
const found = (typed: string | number, ...lines: string[]): (readonly [number, number])[] => placesOfNumber(typed, statblock, wordsOf(...lines)).map(({ rects: [rect] }) => [rect?.[0] ?? 0, rect?.[2] ?? 0]);

describe('the place of a number typed', () => {
  it('is where it stands by itself, brackets and stops apart, and not inside another', () => {
    expect(found(13, 'Armour 13 (hide)', 'Speed 130')).toEqual([[85, 95]]);
    expect(found(13, 'Armour (13), Speed 2d13')).toHaveLength(1);
  });

  it('has the sign printed before it, and is none where that is another than typed', () => {
    expect(found('-1', 'Initiative d10 - 1')).toEqual([[125, 140]]);
    expect(found(1, 'Initiative d10 - 1')).toEqual([]);
    expect(found('-1', 'Will \u22121')).toHaveLength(1);
    expect(found(3, 'Reflex +3')).toHaveLength(1);
  });

  it('is told for each where it stands more than once, and for dice not at all', () => {
    expect(found(4, 'Vigour 4 Pace 4')).toHaveLength(2);
    expect(found('2d8', 'Hits 2d8')).toEqual([]);
  });
});
