import { describe, expect, it } from 'vitest';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { correctionFor, draggedOver, labelIn, markOver, textOfWords } from '../../src/ui/scan/book/markWords';
import { withTokenNumbers } from '../../src/ui/scan/book/ownActions';
import type { PageWord } from '../../src/ui/scan/book/pointWords';

/** Words on lines ten points high, each letter five points wide. */
function wordsOf(...lines: string[]): PageWord[] {
  return lines.flatMap((said, line) => {
    let left = 50;
    return said.split(' ').map((text): PageWord => {
      const word = { text, line, rect: [left, 100 + 12 * line, left + 5 * text.length, 110 + 12 * line] } as unknown as PageWord;
      left += 5 * text.length + 5;
      return word;
    });
  });
}

const statblock = { id: 's', page: 1, rect: [40, 90, 300, 200], fields: {}, read: {} } as unknown as DraftStatblock;

describe('words marked on the page', () => {
  const words = wordsOf('Armour 13 Speed 30 ft.', 'Of the reeds: quiet as snow');
  const texts = ({ label, value }: ReturnType<typeof labelIn>): string[] => [textOfWords(label), textOfWords(value)];

  it('carry their label with them, before their first number or colon', () => {
    expect(texts(labelIn(words.slice(2, 5), words, null))).toEqual(['Speed', '30 ft.']);
    expect(texts(labelIn(words.slice(5), words, null))).toEqual(['Of the reeds', 'quiet as snow']);
  });

  it('find it beside them where they are the value alone, back to the number before', () => {
    expect(texts(labelIn(words.slice(3, 5), words, null))).toEqual(['Speed', '30 ft.']);
  });

  it('find it behind a number nothing stands before, and none among bare numbers', () => {
    const line = wordsOf('3 Quick wits', '26 190 4');
    expect(texts(labelIn(line.slice(0, 1), line, null))).toEqual(['Quick wits', '3']);
    expect(texts(labelIn(line.slice(0, 3), line, null))).toEqual(['Quick wits', '3']);
    expect(texts(labelIn(line.slice(4, 5), line, null))).toEqual(['', '190']);
    const speed = wordsOf('Speed 30 feet', '15 (chain shirt)');
    expect(texts(labelIn(speed.slice(1, 3), speed, null))).toEqual(['Speed', '30 feet']);
    expect(texts(labelIn(speed.slice(3), speed, null))).toEqual(['', '15 (chain shirt)']);
    expect(texts(labelIn(line.slice(3, 4), line, null))).toEqual(['', '26']);
  });

  it('go by the label the sheet has for them where it has one', () => {
    expect(texts(labelIn(words.slice(5), words, 'Of the'))).toEqual(['Of the', 'reeds: quiet as snow']);
  });

  it('are what the user says: with the label where it is printed, or as they typed it', () => {
    const mark = markOver(words, 1, statblock, [120, 100, 165, 108]);
    if (!mark) throw new Error('Nothing was marked.');
    const labelled = labelIn(words.slice(3, 5), words, null);
    expect(correctionFor('value', mark, labelled, 'Speed')).toMatchObject({ kind: 'value', label: { page: 1, rects: [[100, 100, 125, 110]] } });
    expect(correctionFor('value', mark, labelled, 'Pace ')).toMatchObject({ kind: 'value', label: 'Pace' });
    expect(correctionFor('entry', mark, labelled, '')).toEqual({ kind: 'entry', at: { page: 1, rects: mark.rects } });
  });

  it('are one column\u2019s alone where the lines of the page run across two', () => {
    const across = [0, 1, 2].flatMap((line) => [50, 180].map((left, side): PageWord => ({ text: `${side}${line}`, line, rect: [left, 100 + 12 * line, left + 60, 110 + 12 * line] })));
    expect(markOver(across, 1, statblock, [175, 98, 250, 140])?.rects).toEqual([[180, 100, 240, 110], [180, 112, 240, 122], [180, 124, 240, 134]]);
    expect(markOver(across, 1, statblock, [45, 98, 250, 140])?.rects.map(([left, , right]) => [left, right])).toEqual([[50, 240], [50, 240], [50, 240]]);
  });

  it('are none over or under the drag, in whatever order the page holds its words', () => {
    const word = (text: string, line: number, x: number, y: number): PageWord => ({ text, line, rect: [x, y, x + 20, y + 10] });
    const scattered = [word('BODY', 0, 60, 60), word('HARM', 1, 60, 200), word('GUARD', 2, 100, 60), word('7', 3, 60, 80), word('8', 4, 60, 220), word('16', 5, 100, 80)];
    const whole = { page: 0, rect: [50, 50, 300, 300] } as unknown as DraftStatblock;
    expect(draggedOver(scattered, 0, whole, [55, 55, 130, 95]).map(({ text }) => text)).toEqual(['BODY', 'GUARD', '7', '16']);
  });

  it('are taken by a drag that keeps its height to the point', () => {
    expect(draggedOver(words, 1, statblock, [52, 105, 120, 105]).length).toBeGreaterThan(1);
    expect(draggedOver(words, 1, statblock, [52, 105, 120, 105])).toEqual(draggedOver(words, 1, statblock, [52, 103, 120, 107]));
  });

  it('are none outside the statblock', () => {
    expect(markOver(words, 1, { ...statblock, rect: [40, 300, 300, 400] }, [50, 100, 200, 110])).toBeNull();
  });
});

describe("a token's number beside the printed line it was read from", () => {
  const own = { fields: { hp: 7, hp_printed: '7 (2d6)', speed: '20 ft.' }, tokenSources: { hp: 'hp_printed' } };

  it('follows the line as the user mends it, and is open where the line now says none', () => {
    expect(withTokenNumbers(own, { ...own.fields, hp_printed: '9 (2d8)' })).toMatchObject({ hp: 9 });
    expect(withTokenNumbers(own, { ...own.fields, hp_printed: 'as its rider' })).not.toHaveProperty('hp');
  });

  it('stays where the user set the number itself, or changed another line', () => {
    expect(withTokenNumbers(own, { ...own.fields, hp: 40, hp_printed: '9 (2d8)' })).toMatchObject({ hp: 40 });
    expect(withTokenNumbers(own, { ...own.fields, speed: '40 ft.' })).toMatchObject({ hp: 7 });
  });
});
