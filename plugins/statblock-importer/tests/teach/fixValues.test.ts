import { describe, expect, it } from 'vitest';
import { lettersFrom } from '../../src/textReader/teach/fixes/lineLetters';
import type { TemplateField } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { BookLine } from '../../src/detect/detectTypes';
import { rulesReading } from '../../src/textReader/readLayout';
import { fixedValue, fixOneByOne } from '../../src/textReader/teach/fixes/fixedValues';
import type { FieldFix, FixBook, FixValue } from '../../src/textReader/teach/fixes/fixTypes';
import { wordsPlace } from '../../src/textReader/teach/fixes/draggedWords';
import { FACES, LineBook } from '../support/bookLines';
import { inventedGlyphs } from '../support/inventedGlyphs';
import { draggedOver } from '../support/lineLetters';

/** An invented statblock; body text is 8 points, each character 4 points wide, lines 10.4 points apart from y = 40. */
function book(): BookLine[] {
  const { lines } = new LineBook()
    .line(['Mire Toad', FACES.name])
    .line(['Speed:', FACES.label], [' 30 ft., climb 30 ft.', FACES.body])
    .line(['Special:', FACES.label], [' howls at the', FACES.body])
    .line(['moon all night, the ever-', FACES.body])
    .line(['lasting moon.', FACES.body]);
  return lines.map((line, at) => (at === 3 ? { ...line, endHyphen: 'join' } : line));
}

function lineOf(lines: readonly BookLine[], at: number): BookLine {
  const line = lines[at];
  if (!line) throw new Error(`no line ${at}`);
  return line;
}

/** The book `lines` are, which no PDF stands behind: its letters each an equal share of their span. */
const placed = (lines: readonly BookLine[]): Pick<FixBook, 'lines' | 'letters'> => ({ lines, letters: lettersFrom(inventedGlyphs(lines)) });

const yOf = (line: BookLine): readonly [number, number] => [line.bbox[1], line.bbox[3]];

describe('where dragged words stand in the book\'s lines', () => {
  it('finds the words by their text on the line their box lies on, where the line starts and what it opens with', () => {
    const lines = book();
    const [top, bottom] = yOf(lineOf(lines, 1));
    // "Speed:" ends at x = 74; the value's span starts with a space there, so "30" starts at 78.
    const selection = wordsPlace(placed(lines), draggedOver(lines, 0, [[77, top, 158, bottom]]));
    expect([selection?.text, selection?.head.offset, selection?.rows]).toEqual(['30 ft., climb 30 ft.', 7, [{ text: '30 ft., climb 30 ft.', lead: null }]]);
    expect(wordsPlace(placed(lines), draggedOver(lines, 0, [[77, top, 102, bottom]]))?.text).toBe('30 ft.,');
  });

  it('runs line after line over the lines a value is set on, the words as they were taken', () => {
    const lines = book();
    const rects = [2, 3, 4].map((at) => {
      const line = lineOf(lines, at);
      return [at === 2 ? 86 : line.bbox[0], line.bbox[1], line.bbox[2], line.bbox[3]] as const;
    });
    const selection = wordsPlace(placed(lines), draggedOver(lines, 0, rects));
    expect(selection?.text).toBe('howls at the moon all night, the ever- lasting moon.');
    expect(selection?.rows.map((row) => row.text)).toEqual(['howls at the', 'moon all night, the ever-', 'lasting moon.']);
  });

  it('finds words the layer sets on two lines where the book sets one, and words the two readings space otherwise', () => {
    const lines = book();
    const [first, second] = draggedOver(lines, 0, [[77, lineOf(lines, 1).bbox[1], 158, lineOf(lines, 1).bbox[3]]]);
    if (!first || !second) throw new Error('no words');
    expect(wordsPlace(placed(lines), [first, { ...second, line: 99 }])?.text).toBe('30 ft.,');
    const half = (first.rect[0] + first.rect[2]) / 2;
    const split = [{ ...first, text: '3', rect: [first.rect[0], first.rect[1], half, first.rect[3]] as const }, { ...first, text: '0', rect: [half, first.rect[1], first.rect[2], first.rect[3]] as const }, second];
    expect(wordsPlace(placed(lines), split)?.spans).toEqual(wordsPlace(placed(lines), [first, second])?.spans);
  });

  it('finds the one of two alike words that was dragged by where its letters stand, and nothing where its letters do not spell it or stand on no line', () => {
    const lastOf = (text: string): { readonly lines: readonly BookLine[]; readonly words: ReturnType<typeof draggedOver> } => {
      const { lines } = new LineBook().line([text, FACES.body]);
      const line = lineOf(lines, 0);
      return { lines, words: draggedOver(lines, 0, [[line.bbox[2] - 7, line.bbox[1], line.bbox[2], line.bbox[3]]]) };
    };
    const { lines, words: last } = lastOf('Tally: 13 | Mark 13');
    expect(last.map((word) => word.text)).toEqual(['13']);
    expect(wordsPlace(placed(lines), last)?.head.offset).toBe(17);
    const far = lastOf('Mark 13 | Mark 13');
    expect(wordsPlace(placed(far.lines), far.words)?.head.offset).toBe(15);
    const same = lastOf('x 13 x 13');
    expect(wordsPlace(placed(same.lines), same.words)?.head.offset).toBe(7);
    const [word] = last;
    if (!word) throw new Error('no word');
    expect(wordsPlace(placed(lines), [{ ...word, text: '\u22122' }])).toBeNull();
    expect(wordsPlace(placed(lines), [{ ...word, page: 3 }])).toBeNull();
    expect(wordsPlace(placed(book()), [{ ...word, rect: [400, 400, 500, 420] }])).toBeNull();
  });
});

const FIELDS: Record<string, TemplateField> = {
  speed: { key: 'speed', label: 'Speed', type: 'text' },
  climb: { key: 'climb', label: 'Climb', type: 'number' },
  attacks: { key: 'attacks', label: 'Attacks', type: 'entries' },
  initiative: { key: 'initiative', label: 'Initiative', type: 'number' },
};

function fixBook(lines: readonly BookLine[]): FixBook {
  return { lines, letters: lettersFrom(inventedGlyphs(lines)), reading: rulesReading(lines, []), mapping: { variants: [] }, template: () => 'test', field: (_record, key) => FIELDS[key], recordReading: () => null, labelRecords: () => 0, read: () => null, kind: () => null };
}

const statblock = { parts: [{ page: 0, rect: [40, 30, 300, 100] as const }] };
const fix = (key: string, value: FixValue): FieldFix => ({ statblock, key, value });

describe('a fix\'s own value', () => {
  it('reads the words of its region as the field\'s type', () => {
    const lines = book();
    const [top, bottom] = yOf(lineOf(lines, 1));
    const learnt = fixOneByOne(fixBook(lines), [
      { fix: fix('speed', { kind: 'region', words: draggedOver(lines, 0, [[77, top, 158, bottom]]) }), record: null },
      { fix: fix('climb', { kind: 'region', words: draggedOver(lines, 0, [[134, top, 142, bottom]]) }), record: null },
    ]);
    expect(learnt.values.map((value) => [value.key, value.value])).toEqual([['speed', '30 ft., climb 30 ft.'], ['climb', 30]]);
    expect(learnt.ruled.size).toBe(0);
  });

  it('reads a number printed with a note after it as the reader does: the number at its start, the whole text where the note changes it', () => {
    const { lines } = new LineBook()
      .line(['Initiative:', FACES.label], [' +2 (17)', FACES.body])
      .line(['Initiative:', FACES.label], [' 7 abroad, 9 in lair', FACES.body]);
    // "Initiative:" ends at x = 94, so the value's first character after the space starts at 98.
    const value = (at: number): FieldFix => fix('initiative', { kind: 'region', words: draggedOver(lines, 0, [[97, lineOf(lines, at).bbox[1], 400, lineOf(lines, at).bbox[3]]]) });
    expect(fixedValue(fixBook(lines), { fix: value(0), record: null })).toBe(2);
    expect(fixedValue(fixBook(lines), { fix: value(1), record: null })).toBe('7 abroad, 9 in lair');
    expect(fixedValue(fixBook(lines), { fix: fix('initiative', { kind: 'typed', text: '+2 (17)' }), record: null })).toBe(2);
  });

  it('reads a number in brackets alone, dragged after the dice it is the average of, as the number; text keeps its brackets', () => {
    expect(fixedValue(fixBook(book()), { fix: fix('initiative', { kind: 'typed', text: '(31)' }), record: null })).toBe(31);
    expect(fixedValue(fixBook(book()), { fix: fix('speed', { kind: 'typed', text: '(31)' }), record: null })).toBe('(31)');
  });

  it('takes entries dragged over as their lines open with lead-ins, a line without one going on the entry before', () => {
    const { lines } = new LineBook()
      .line(['Bite.', FACES.entry], [' 1d6 piercing', FACES.body])
      .line(['Tongue.', FACES.entry], [' pulls a foe', FACES.body])
      .line(['onto its back.', FACES.body]);
    const words = draggedOver(lines, 0, lines.map((line) => line.bbox));
    expect(fixedValue(fixBook(lines), { fix: fix('attacks', { kind: 'region', words }), record: null }))
      .toEqual([{ name: 'Bite', desc: '1d6 piercing' }, { name: 'Tongue', desc: 'pulls a foe onto its back.' }]);
  });

  it('empties the field on none, takes typed entries line by line, and sets nothing for a value confirmed as read', () => {
    const lines = book();
    expect(fixedValue(fixBook(lines), { fix: fix('speed', { kind: 'none' }), record: null })).toBeNull();
    expect(fixedValue(fixBook(lines), { fix: fix('attacks', { kind: 'typed', text: 'Bite. 1d6 piercing\nTongue. pulls a foe' }), record: null }))
      .toEqual([{ name: 'Bite', desc: '1d6 piercing' }, { name: 'Tongue', desc: 'pulls a foe' }]);
    expect(fixedValue(fixBook(lines), { fix: fix('speed', { kind: 'right' }), record: null })).toBeUndefined();
  });
});
