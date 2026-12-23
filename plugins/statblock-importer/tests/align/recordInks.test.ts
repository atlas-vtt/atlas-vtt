import { describe, expect, it } from 'vitest';
import type { StatRecord } from '../../src/detect/detectTypes';
import type { ReadingRules } from '../../src/textReader/align/readingTypes';
import { readRecord } from '../../src/textReader/align/recordReading';
import { FACES, LineBook } from '../support/bookLines';

const RULES: ReadingRules = {
  labels: new Set(['hp', 'morale', 'special']),
  beside: new Set(),
  side: 'after',
  labelInks: new Set(['Sans-Bold#0']),
  entryLook: null,
  scoreLabels: new Set(),
};

const pinkLabel = { name: 'Mono-Bold', size: 7, color: 0xff41b4, bold: true };
const pinkBody = { name: 'Mono-Regular', size: 7, color: 0xff41b4 };

function readingOf(book: LineBook, rules: ReadingRules): ReturnType<typeof readRecord> {
  const record = { id: 'r', key: 'r', name: 'Bog hag', nameSpan: 'p0:s0', lines: book.lines.map((_, index) => index) } as unknown as StatRecord;
  return readRecord(book.lines, record, rules, '');
}

function pairsOf(book: LineBook, rules: ReadingRules): string[][] {
  return readingOf(book, rules).pairs.map((pair) => [pair.printed, pair.value]);
}

describe('a record whose labels stand in no ink the book knows', () => {
  it('reads a statblock set in a colour of its own by the ink its labels are set in there', () => {
    const book = new LineBook()
      .line(['HP', pinkLabel], [' 9 ', pinkBody], ['Morale', pinkLabel], [' 6', pinkBody])
      .line(['Mossy hide', pinkLabel], [' -d2', pinkBody])
      .line(['Talons', pinkLabel], [' d6', pinkBody])
      .line(['Special', pinkLabel], [' Sinks into mud and waits.', pinkBody]);
    expect(pairsOf(book, RULES)).toEqual([['HP', '9'], ['Morale', '6'], ['Mossy hide', '-d2'], ['Talons', 'd6'], ['Special', 'Sinks into mud and waits.']]);
  });

  it('reads the labels a record sets in an ink of its own even where another of its labels stands in the book\'s label ink', () => {
    const rules = { ...RULES, labels: new Set(['size', 'armor', 'sensors', 'boost']) };
    const book = new LineBook()
      .line(['Size:', pinkLabel], [' 1 ', pinkBody], ['Sensors:', pinkLabel], [' 10', pinkBody])
      .line(['Armor:', pinkLabel], [' 0', pinkBody])
      .line(['Once a turn you may ', FACES.body], ['BOOST', FACES.label], [' as a free action.', FACES.body]);
    expect(pairsOf(book, rules).slice(0, 3)).toEqual([['Size', '1'], ['Sensors', '10'], ['Armor', '0']]);
  });

  it('keeps one styled word in another ink inside its text where the record\'s labels stand in the book\'s label ink', () => {
    const rules = { ...RULES, labels: new Set(['hp', 'morale', 'ambush']) };
    const book = new LineBook()
      .line(['HP', FACES.label], [' 9 ', FACES.body], ['Morale', FACES.label], [' 6', FACES.body])
      .line(['Hides and waits for an ', FACES.body], ['Ambush', pinkLabel], [' from the reeds.', FACES.body]);
    const reading = readingOf(book, rules);
    expect(reading.pairs.map((pair) => [pair.printed, pair.value])).toEqual([['HP', '9'], ['Morale', '6']]);
    expect(reading.free.map((part) => part.text)).toEqual(['Hides and waits for an Ambush from the reeds.']);
  });

  it('ends a value at the next styled run in its labels\' ink where the book knows no label ink at all', () => {
    const book = new LineBook().line(['HP', FACES.label], [' 9 ', FACES.body], ['Morale', FACES.label], [' 6 ', FACES.body], ['Mossy hide', FACES.label], [' -d2 ', FACES.body], ['Talons', FACES.label], [' d6', FACES.body]);
    expect(pairsOf(book, { ...RULES, labelInks: new Set() })).toEqual([['HP', '9'], ['Morale', '6'], ['Mossy hide', '-d2'], ['Talons', 'd6']]);
  });

  it('reads labels set in one run with their values, a lone dash as the value, and keeps the next line out of the last value', () => {
    const heavy = { name: 'Humanist-ExtraBold', size: 8, color: 0x121212, bold: true };
    const book = new LineBook()
      .line(['hP 12', heavy], ['    ', heavy], ['Morale –', heavy])
      .line(['Bony claws d6', heavy]);
    const reading = readingOf(book, RULES);
    expect(reading.pairs.map((pair) => [pair.printed, pair.value])).toEqual([['hP', '12'], ['Morale', '–']]);
    expect(reading.free.map((part) => part.text)).toEqual(['Bony claws d6']);
  });
});
