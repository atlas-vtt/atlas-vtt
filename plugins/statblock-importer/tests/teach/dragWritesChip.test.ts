import { beforeAll, describe, expect, it } from 'vitest';
import { lettersFrom } from '../../src/textReader/teach/fixes/lineLetters';
import type { FieldValue, TemplateField } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { BookLine } from '../../src/detect/detectTypes';
import { rulesReading } from '../../src/textReader/readLayout';
import { wordsPlace } from '../../src/textReader/teach/fixes/draggedWords';
import { fixedValue, typedValue } from '../../src/textReader/teach/fixes/fixedValues';
import type { DraggedWord, FixBook } from '../../src/textReader/teach/fixes/fixTypes';
import { pageWords, pointedWords, withoutLabel, type PageWord } from '../../src/ui/scan/book/pointWords';
import { dragPage, type DragPage } from '../support/dragPage';

/**
 * A drag writes what its chip shows: Extract's screen takes the words from the page's exact letter boxes and shows them,
 * and the value the fix sets is made of those words; the learner finds them in its own lines by the letters standing
 * where they do. The page is invented, drawn in the standard fonts and read through MuPDF as the plugin reads it.
 */

const FIELDS: Record<string, TemplateField> = {
  number: { key: 'number', label: 'Number', type: 'number' },
  text: { key: 'text', label: 'Text', type: 'text' },
  rating: { key: 'rating', label: 'Rating', type: 'rating' },
};

let page: DragPage;
let words: PageWord[];

beforeAll(async () => {
  page = await dragPage([
    [{ text: 'Initiative: +2 | Damage Immunities: Acid, Cold, Fire, Thunder' }],
    [{ text: 'Initiative: +2 | Armor Class: 15 | Movement: 40 ft.' }],
    [{ text: 'Illumination: 11 | WWWWW MMMMM' }],
    // The bar is set 0.3 points after "13", over the space drawn after it.
    [{ text: 'Tally: 13 ' }, { text: '| Mark', gap: -2.48 }],
    [{ text: 'Armor: ' }, { text: '−', font: 'symbol' }, { text: '2' }],
    [{ text: 'Bonus: ' }, { text: '+', font: 'bold' }, { text: '2' }],
    [{ text: 'Senses: darkvision 60 ft.,' }],
    [{ text: 'passive Perception 12' }],
    [{ text: 'Challenge: 1/2 (XP 100)' }],
    [{ text: 'Speed: 30 ft.' }],
    [{ text: 'Alertness: ' }, { text: '−', font: 'symbol' }, { text: '2 | Reflex: -2' }],
    [{ text: 'Alertness: 15' }],
    [{ text: 'Awareness: 15' }],
    // Set apart by a gap as a table sets its values, so the text layer starts a line of its own at the value.
    [{ text: 'Alertness:' }, { text: '−', font: 'symbol', gap: 18 }, { text: '2 | Reflex: -2' }],
    [{ text: 'Base Defense Rating: ' }, { text: '−', font: 'symbol' }, { text: '2 | Lair Defense Rating: -2' }],
    [{ text: 'Base Defense Rating: 2 | Lair Defense Rating: 2' }],
    [{ text: 'Alertness:' }, { text: '15 ', gap: 18 }, { text: '•', font: 'symbol' }, { text: ' Guard: 10' }],
    [{ text: 'Reflex: 15' }],
    [{ text: 'Reach: ' }, { text: '−', font: 'symbol' }, { text: '5 | Reach: -5' }],
    [{ text: 'Reach: 5 | Reach: 5' }],
  ]);
  words = pageWords(page.layer);
});

const book = (lines: readonly BookLine[] = page.lines): FixBook => ({
  lines, letters: lettersFrom(() => page.glyphs), reading: rulesReading(page.lines, []), mapping: { variants: [] }, template: () => 'test', field: (_record, key) => FIELDS[key],
  recordReading: () => null, labelRecords: () => 0, read: () => null, kind: () => null,
});

/** The words a drag from the first of `from` to the last of `to` takes, each by its text on its line of the layer. */
function dragged(from: readonly [line: number, text: string], to = from): { readonly chip: string; readonly words: readonly DraggedWord[] } {
  const find = ([line, text]: readonly [number, string]): PageWord => {
    const found = words.find((word) => word.line === line && word.text === text);
    if (!found) throw new Error(`The layer sets no "${text}" on line ${line}: ${words.filter((word) => word.line === line).map((word) => word.text).join(' ')}`);
    return found;
  };
  const [first, last] = [find(from), find(to)];
  const pointed = withoutLabel(pointedWords(words, 0, [first.rect[0] + 1, first.rect[1] + 2, last.rect[2] - 1, last.rect[3] - 2]), 0, undefined);
  return { chip: pointed.text, words: pointed.words };
}

function written(key: string, taken: readonly DraggedWord[]): FieldValue | null | undefined {
  return fixedValue(book(), { fix: { statblock: { parts: [{ page: 0, rect: [0, 0, 612, 792] }] }, key, value: { kind: 'region', words: taken } }, record: null });
}

/** The chip, the value written, and whether the value is the chip's text read as the field. */
function both(key: string, drag: ReturnType<typeof dragged>): [string, FieldValue | null | undefined, boolean] {
  const value = written(key, drag.words);
  return [drag.chip, value, JSON.stringify(value) === JSON.stringify(typedValue(FIELDS[key], drag.chip))];
}

describe('a drag writes what its chip shows', () => {
  it('writes the number dragged over on a line in a proportional font, whatever stands before it', () => {
    expect(both('number', dragged([0, '+2']))).toEqual(['+2', 2, true]);
    expect(both('number', dragged([1, '+2']))).toEqual(['+2', 2, true]);
    expect(both('number', dragged([2, '11']))).toEqual(['11', 11, true]);
  });

  it('writes no separator set tight beside the value or taken after it, a bar too, and keeps a minus from a symbol font and a sign set in a run of its own', () => {
    expect(both('text', dragged([3, '13']))).toEqual(['13', '13', true]);
    // A drag over a value and the bar the book sets after it, as the highlight of a value read with its bar covers both.
    expect(both('text', dragged([3, '13'], [3, '|']))).toEqual(['13', '13', true]);
    expect(both('number', dragged([4, '−2']))).toEqual(['−2', -2, true]);
    expect(both('number', dragged([5, '+2']))).toEqual(['+2', 2, true]);
  });

  it('writes a value across a line break, a fraction, and a number with its unit into a text field and into a number field', () => {
    expect(both('text', dragged([6, 'darkvision'], [7, '12']))).toEqual(['darkvision 60 ft., passive Perception 12', 'darkvision 60 ft., passive Perception 12', true]);
    expect(both('rating', dragged([8, '1/2']))).toEqual(['1/2', typedValue(FIELDS.rating, '1/2'), true]);
    expect(both('text', dragged([9, '30'], [9, 'ft.']))).toEqual(['30 ft.', '30 ft.', true]);
    expect(both('number', dragged([9, '30'], [9, 'ft.']))).toEqual(['30 ft.', 30, true]);
  });

  it('writes every word of a drag the text layer sets on two lines where the book sets one', () => {
    const drag = dragged([0, 'Acid,'], [0, 'Thunder']);
    const split = drag.words.map((word, at) => (at < 2 ? word : { ...word, line: 99 }));
    expect([drag.chip, written('text', split)]).toEqual(['Acid, Cold, Fire, Thunder', 'Acid, Cold, Fire, Thunder']);
  });

  it('finds the words in the book\'s own lines to learn from by the letters standing where they do, and teaches nothing by words the reader cannot say', () => {
    const place = (drag: ReturnType<typeof dragged>): string | null => {
      const found = wordsPlace(book(), drag.words);
      return found ? found.head.text.slice(found.head.offset) : null;
    };
    expect(place(dragged([0, '+2']))).toBe('+2 | Damage Immunities: Acid, Cold, Fire, Thunder');
    expect(place(dragged([1, '15']))).toBe('15 | Movement: 40 ft.');
    expect(place(dragged([4, '−2']))).toBeNull();
  });

  it('does not take the same text further along the line for the words: the book\'s line leaves the symbol font\'s minus out, and "-2" stands after another label', () => {
    const drag = dragged([10, '−2']);
    expect([drag.chip, wordsPlace(book(), drag.words)]).toEqual(['−2', null]);
  });

  it('takes no other place on the line for the words where a table sets them apart, where two labels end alike, or where the same label stands twice', () => {
    const place = (drag: ReturnType<typeof dragged>): number | null => wordsPlace(book(), drag.words)?.head.offset ?? null;
    expect(place(dragged([14, '−2']))).toBeNull();
    expect(place(dragged([15, '−2']))).toBeNull();
    expect(place(dragged([16, '2']))).toBe('Base Defense Rating: '.length);
    expect(place(dragged([20, '−5']))).toBeNull();
    const twice = words.filter((word) => word.line === 21 && word.text === '5');
    expect(twice.map((word) => wordsPlace(book(), [{ ...word, page: 0 }])?.head.offset)).toEqual(['Reach: '.length, 'Reach: 5 | Reach: '.length]);
  });

  it('finds a number on its own line past a bullet from a symbol font, not the same number ending a line that reaches up over it', () => {
    const drag = dragged([18, '15']);
    const [own, next] = [page.lines.find((line) => line.text.startsWith('Alertness: 15') && line.text.includes('Guard')), page.lines.find((line) => line.text === 'Reflex: 15')];
    if (!own || !next) throw new Error('the page holds no such two lines');
    const boxed = page.lines.map((line) => (line === next ? { ...line, bbox: [line.bbox[0], own.bbox[1], line.bbox[2], line.bbox[3]] as const } : line));
    const head = wordsPlace(book(boxed), drag.words)?.head;
    expect([head?.text.slice(0, head.offset), head?.text.slice(head.offset, head.offset + 2)]).toEqual(['Alertness: ', '15']);
  });

  it('finds the words on their own line where the book boxes its lines otherwise and another line holding the same text reaches over them', () => {
    const drag = dragged([11, '15']);
    const [own, next] = page.lines.filter((line) => line.text.endsWith(': 15'));
    if (!own || !next) throw new Error('the page holds no two lines ending in 15');
    const middle = (own.bbox[1] + own.bbox[3]) / 2;
    // The first line boxed with something tall set on it, the second reaching up over the first's words.
    const boxed = page.lines.map((line) => (line === own ? { ...line, bbox: [line.bbox[0], line.bbox[1] - 30, line.bbox[2], line.bbox[3]] as const } : line === next ? { ...line, bbox: [line.bbox[0], middle - 2, line.bbox[2], line.bbox[3]] as const } : line));
    expect(wordsPlace(book(boxed), drag.words)?.head).toEqual({ text: 'Alertness: 15', offset: 11 });
  });
});
