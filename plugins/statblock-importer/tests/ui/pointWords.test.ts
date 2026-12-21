import { describe, expect, it } from 'vitest';
import type { LayerLine } from '../../src/scan/scanTypes';
import { chipText, insideStatblock, onlyPlace, pageWords, pointedWords, withoutLabel } from '../../src/ui/scan/book/pointWords';
import { editedFix, pointFit } from '../../src/ui/scan/book/useFixActions';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';

/** A line of words, each 30 points wide with 5 between, from `x` at height `y`. */
function line(y: number, words: readonly string[], x = 40): LayerLine {
  const placed = words.map((text, at) => ({ text, x0: x + at * 35, y0: y, x1: x + at * 35 + 30, y1: y + 10, top: y, bottom: y + 10 }));
  return { text: words.join(' '), words: placed, x0: x, y0: y, x1: x + words.length * 35, y1: y + 10 };
}

const LINES = [line(100, ['Armor', 'Class', '17']), line(112, ['Speed', '30', 'ft.,', 'climb']), line(124, ['30', 'ft.', 'Hit', 'Points']), line(136, ['7d8', '(31)', '7', '(9 in lair)']), line(148, ['Tally:', '13', '|', 'Mark;'])];
const WORDS = pageWords(LINES);
const STATBLOCK = { page: 2, rect: [36, 90, 300, 400], continuation: undefined, furtherParts: undefined } as unknown as DraftStatblock;
const field = (type: string) => ({ key: 'x', label: 'X', type }) as never;

describe('pointing at the words a value stands in', () => {
  it('takes the words a drag touches across their middles, over two lines every word read from the first to the last, as one part per line, and their text', () => {
    const pointed = pointedWords(WORDS, 2, [80, 113, 100, 126]);
    expect(pointedWords(WORDS, 2, [80, 101, 140, 109]).text).toBe('Class 17');
    expect(pointed.text).toBe('30 ft., climb 30 ft.');
    expect(pointed.parts).toHaveLength(2);
    expect(pointed.parts.map((part) => part.page)).toEqual([2, 2]);
    expect(pointed.parts.map((part) => part.rect)).toEqual([[75, 112, 175, 122], [40, 124, 105, 134]]);
    expect(pointed.words.map((word) => [word.text, word.page, word.line])).toEqual([['30', 2, 1], ['ft.,', 2, 1], ['climb', 2, 1], ['30', 2, 2], ['ft.', 2, 2]]);
    expect(pointedWords(WORDS, 2, [0, 0, 10, 10]).words).toEqual([]);
  });

  it('takes whole words whose middles the drag covers, or the one word it lies inside, and shows the text as it is written', () => {
    expect(pointedWords(WORDS, 2, [72, 149, 112, 157]).text).toBe('13');
    expect(pointedWords(WORDS, 2, [80, 149, 85, 157]).text).toBe('13');
    expect(pointedWords(WORDS, 2, [150, 149, 170, 157]).text).toBe('Mark');
    // Lines set close together: the line above reaches a point into this one's words, which a drag over them touches.
    const close = pageWords([line(100, ['Att', 'Curse', 'or', 'dust']), line(109, ['20′)', 'Fly', '20', 'Morale'])]);
    expect(pointedWords(close, 2, [76, 109, 139, 119]).text).toBe('Fly 20');
  });

  it('runs on to no line a recogniser set over the first word\'s own, and takes no word of another line lying inside a word it takes, as the lower figure of a fraction read as a line of its own', () => {
    const cr = line(100, ['CR', '1/8', '(XP', '25;', 'PB', '+2)']);
    const figure: LayerLine = { text: '8', words: [{ text: '8', x0: 92, y0: 104, x1: 100, y1: 110, top: 104, bottom: 110 }], x0: 92, y0: 104, x1: 100, y1: 110 };
    expect(pointedWords(pageWords([cr, figure, line(124, ['Traits'])]), 2, [76, 105, 104, 111]).text).toBe('1/8');
    expect(pointedWords(pageWords([cr, figure, line(124, ['Traits'])]), 2, [92, 105, 98, 111]).text).toBe('8');
  });

  it('takes the words its middle line crosses where a drag is too thin to cover a word\'s middle: a flat one along a line, a narrow one down a column of lines', () => {
    expect(pointedWords(WORDS, 2, [72, 117, 142, 118]).words.map((word) => word.text)).toEqual(['30', 'ft.,']);
    expect(pointedWords(WORDS, 2, [44, 113, 46, 133]).text).toBe('Speed 30 ft., climb 30');
    expect(pointedWords(WORDS, 2, [71, 113, 74, 133]).words).toEqual([]);
  });

  it('takes along a thin drag only the words whose middle it crosses, as a drag of normal height does, not the neighbours it touches', () => {
    const armour = pageWords([line(100, ['AC', '17', 'HP'])]);
    expect([pointedWords(armour, 2, [68, 105, 112, 106]).text, pointedWords(armour, 2, [68, 101, 112, 109]).text]).toEqual(['17', '17']);
  });

  it('tells a thin drag by its own shape: one down three lines over a short word\'s middle takes every line it crosses', () => {
    const short: LayerLine = { text: 'in the dark', words: [{ text: 'in', x0: 40, y0: 100, x1: 52, y1: 110, top: 100, bottom: 110 }, { text: 'the', x0: 56, y0: 100, x1: 76, y1: 110, top: 100, bottom: 110 }, { text: 'dark', x0: 80, y0: 100, x1: 110, y1: 110, top: 100, bottom: 110 }], x0: 40, y0: 100, x1: 110, y1: 110 };
    expect(pointedWords(pageWords([short, line(112, ['Speed', '30']), line(124, ['ft.'])]), 2, [44, 101, 48, 133]).text).toBe('in the dark Speed 30 ft.');
  });

  it('keeps the words of a line set close under a tall one, whose middles lie inside its words\' boxes', () => {
    const tall: LayerLine = { text: 'Vulnerabilities Cold', words: [{ text: 'Vulnerabilities', x0: 40, y0: 100, x1: 110, y1: 120, top: 100, bottom: 120 }, { text: 'Cold', x0: 115, y0: 100, x1: 140, y1: 120, top: 100, bottom: 120 }], x0: 40, y0: 100, x1: 140, y1: 120 };
    const next: LayerLine = { text: '5 in water', words: [{ text: '5', x0: 40, y0: 112, x1: 46, y1: 122, top: 112, bottom: 122 }, { text: 'in', x0: 50, y0: 112, x1: 60, y1: 122, top: 112, bottom: 122 }, { text: 'water', x0: 64, y0: 112, x1: 90, y1: 122, top: 112, bottom: 122 }], x0: 40, y0: 112, x1: 90, y1: 122 };
    expect(pointedWords(pageWords([tall, next]), 2, [38, 101, 142, 121]).text).toBe('Vulnerabilities Cold 5 in water');
  });

  it('runs a word broken at the end of a line into the next line, the hyphen kept, and joins no other words so', () => {
    const broken = pageWords([line(100, ['Immune', 'to', 'blud-']), line(112, ['geoning', 'and', 'non-']), line(124, ['Magical', '-', '2'])]);
    expect(pointedWords(broken, 2, [40, 101, 70, 121]).text).toBe('Immune to blud-geoning');
    expect(pointedWords(broken, 2, [40, 113, 140, 133]).text).toBe('geoning and non- Magical - 2');
    expect(pointedWords(pageWords([line(100, ['well-', 'known', 'foe'])]), 2, [40, 101, 140, 109]).text).toBe('well- known foe');
  });

  it('tells words inside the statblock from words outside it, and finds where typed text stands exactly once among its own words', () => {
    expect(insideStatblock(pointedWords(WORDS, 2, [40, 100, 70, 110]), [{ page: 2, rect: [36, 90, 300, 400] }])).toBe(true);
    expect(insideStatblock(pointedWords(WORDS, 2, [40, 100, 70, 110]), [{ page: 2, rect: [36, 115, 300, 400] }])).toBe(false);
    expect(onlyPlace(WORDS, 2, [{ page: 2, rect: [36, 90, 300, 400] }], 'climb 30 ft.')?.text).toBe('climb 30 ft.');
    expect(onlyPlace(WORDS, 2, [{ page: 2, rect: [36, 90, 300, 400] }], '30 ft.')).toBeNull();
    expect(onlyPlace(WORDS, 2, [{ page: 2, rect: [36, 90, 300, 400] }], 'fly 60 ft.')).toBeNull();
  });

  it('says what a pointing could not settle: no words, words outside the statblock, words unfit for a number', () => {
    expect(pointFit(pointedWords(WORDS, 2, [0, 0, 10, 10]), STATBLOCK, field('text'))).toBe('no-text');
    expect(pointFit(pointedWords(WORDS, 2, [40, 100, 70, 110]), { ...STATBLOCK, rect: [36, 115, 300, 400] }, field('text'))).toBe('outside');
    expect(pointFit(pointedWords(WORDS, 2, [40, 100, 70, 110]), STATBLOCK, field('number'))).toBe('bad-text');
    expect(pointFit(pointedWords(WORDS, 2, [110, 100, 140, 110]), STATBLOCK, field('number'))).toBe('fits');
  });

  it('takes the words a drag took as the learner takes them: a number in brackets alone fits a number, one with a note does not', () => {
    expect(pointFit(pointedWords(WORDS, 2, [75, 137, 105, 145]), STATBLOCK, field('number'))).toBe('fits');
    expect(pointFit(pointedWords(WORDS, 2, [110, 137, 175, 145]), STATBLOCK, field('number'))).toBe('bad-text');
  });

  it('turns a value changed in the sheet into a fix: cleared holds nothing, text found once is its place, other text is typed, other shapes teach nothing', () => {
    const place = (text: string) => onlyPlace(WORDS, 2, [{ page: 2, rect: [36, 90, 300, 400] }], text);
    expect(editedFix(STATBLOCK, 'speed', undefined, place)).toEqual({ kind: 'none' });
    expect(editedFix(STATBLOCK, 'speed', 'climb 30 ft.', place)).toMatchObject({ kind: 'region' });
    expect(editedFix(STATBLOCK, 'speed', '30 ft.', place)).toEqual({ kind: 'typed', text: '30 ft.' });
    expect(editedFix(STATBLOCK, 'stats', [1, 2], place)).toBeNull();
  });

  it('leaves out the field\'s label a drag touched before the value, but keeps words that are only the label', () => {
    expect(withoutLabel(pointedWords(WORDS, 2, [40, 101, 140, 109]), 2, 'Armor Class').text).toBe('17');
    expect(withoutLabel(pointedWords(WORDS, 2, [40, 101, 105, 109]), 2, 'Armor Class').text).toBe('Armor Class');
    expect(withoutLabel(pointedWords(WORDS, 2, [75, 113, 140, 121]), 2, 'Speed').text).toBe('30 ft.');
  });

  it('leaves out the shorter label a book prints for the field, the last words of its label, as the fix then writes the value', () => {
    const immunities = pageWords([line(100, ['Immunities', 'Acid,', 'Cold'])]);
    expect(withoutLabel(pointedWords(immunities, 2, [40, 101, 145, 109]), 2, 'Damage Immunities').text).toBe('Acid, Cold');
    expect(withoutLabel(pointedWords(WORDS, 2, [75, 101, 140, 109]), 2, 'Armor Class').text).toBe('17');
    expect(withoutLabel(pointedWords(WORDS, 2, [40, 101, 140, 109]), 2, 'Walking Speed').text).toBe('Armor Class 17');
  });

  it('shows in the chip the value read at the lit place where a drag takes that place\'s words, word for word, as the learner then writes it; else the words', () => {
    const rating = pageWords([line(100, ['Challenge', '14', '(XP', '11,500;', 'PB', '+5)'])]);
    // The value was read as 14 from "14 (XP 11,500; PB +5)".
    const place = [[75, 100, 245, 110]] as const;
    const over = pointedWords(rating, 2, [75, 101, 245, 109]);
    expect([over.text, chipText(over, rating, place, 14)]).toEqual(['14 (XP 11,500; PB +5)', '14']);
    const part = pointedWords(rating, 2, [75, 101, 175, 109]);
    expect(chipText(part, rating, place, 14)).toBe('14 (XP 11,500');
    expect([chipText(over, rating, null, 14), chipText(over, rating, place, undefined)]).toEqual(['14 (XP 11,500; PB +5)', '14 (XP 11,500; PB +5)']);
  });
});
