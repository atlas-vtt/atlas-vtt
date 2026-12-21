import { describe, expect, it } from 'vitest';
import { buildParagraphs } from '../../src/textReader/align/paragraphs';
import { readRecord } from '../../src/textReader/align/recordReading';
import type { BookLine, StatRecord } from '../../src/detect/detectTypes';
import type { ReadingRules } from '../../src/textReader/align/readingTypes';
import { scoreCells } from '../../src/textReader/align/scoreCells';
import { besidePairs, segmentLine } from '../../src/textReader/align/segments';
import { FACES, LineBook, type Run } from '../support/bookLines';

const RULES: ReadingRules = {
  labels: new Set(['difficulty', 'hp', 'speed', 'str', 'dex']),
  beside: new Set(['hp', 'armor', 'str', 'dex', 'wil']),
  side: 'before',
  labelInks: new Set(['Sans-Bold#0']),
  entryLook: null,
  scoreLabels: new Set(['str', 'dex', 'wil']),
};

describe('reading a record', () => {
  it('cuts a line at its labels and keeps a one-off weapon name as a rare label', () => {
    const [line] = new LineBook().line(['Difficulty:', FACES.label], [' 12 | ', FACES.body], ['Claws:', FACES.label], [' Melee | 1d8 phy', FACES.body]).lines;
    const segments = line ? segmentLine(line, RULES) : [];
    expect(segments.map((segment) => [segment.label, segment.text.trim(), segment.rare])).toEqual([['difficulty', '12 |', false], ['claws', 'Melee | 1d8 phy', true]]);
  });

  it('reads value-before stat lines, keeps the labels as printed and the rest for the attacks', () => {
    expect(besidePairs('12 HP, 1 Armor, 14 STR, 9 DEX, 8 WIL, bite (d10),', RULES)).toEqual([
      { label: 'hp', printed: 'HP', value: '12' }, { label: 'armor', printed: 'Armor', value: '1' }, { label: 'str', printed: 'STR', value: '14' },
      { label: 'dex', printed: 'DEX', value: '9' }, { label: 'wil', printed: 'WIL', value: '8' },
      { label: '_rest', printed: '_rest', value: 'bite (d10)' },
    ]);
  });

  it('starts an entry at a styled lead-in after the stat lines, and a heading before them is a slot', () => {
    const book = new LineBook()
      .line(['Tier 1 Skulk', FACES.tier])
      .line(['Difficulty:', FACES.label], [' 12', FACES.body])
      .line(['FEATURES', FACES.head])
      .line(['Cling - Passive:', FACES.entry], [' It climbs walls.', FACES.body])
      .line(['It never falls.', FACES.body]);
    const kinds = buildParagraphs(book.lines, { ...RULES, side: 'after', beside: new Set() }).map((paragraph) => [paragraph.kind, paragraph.lines.length]);
    expect(kinds).toEqual([['text', 1], ['stat', 1], ['head', 1], ['entry', 2]]);
  });

  it('heads a list with a line in small capitals right above an entry, even right under the stat lines', () => {
    const smallCaps = { name: 'Sans-Bold', size: 7, bold: true };
    const kinds = (second: Run, head = 'ACTIONS'): string[] => {
      const book = new LineBook().line(['Difficulty:', FACES.label], [' 12', FACES.body]).line([head, smallCaps]).line(second, [' It bites.', FACES.body]);
      return buildParagraphs(book.lines, { ...RULES, side: 'after', beside: new Set() }).map((paragraph) => paragraph.kind);
    };
    expect(kinds(['Bite.', FACES.entry])).toEqual(['stat', 'head', 'entry']);
    expect(kinds(['Bite', FACES.body])).not.toContain('head');
    expect(kinds(['Bite.', FACES.entry], '(DCB)')).not.toContain('head');
  });

  it('ends a stat value at a styled "Name:" line in another ink, though the value ends in a number', () => {
    const book = new LineBook()
      .line(['Difficulty:', FACES.label], [' 1d3', FACES.body])
      .line(['Gear:', { name: 'Serif-Bold', size: 8, bold: true }], [' A rusty sword and a lantern.', FACES.body]);
    const kinds = buildParagraphs(book.lines, { ...RULES, side: 'after', beside: new Set(), entryLook: 'Sans-BoldItalic#0' }).map((paragraph) => [paragraph.kind, paragraph.lines.length]);
    expect(kinds).toEqual([['stat', 1], ['entry', 1]]);
  });

  it('reads traits under a row of stat cells as entries, though their names recur or their text opens with a number', () => {
    const trait = { name: 'Serif-Bold', size: 8, bold: true };
    const book = new LineBook()
      .line(['Level', FACES.label], [' 3 ', FACES.body], ['AC', FACES.label], [' 13 ', FACES.body], ['HP', FACES.label], [' 13', FACES.body])
      .line(['Dark sight:', trait], [' Can see normally without light.', FACES.body])
      .line(['Magic Resistance:', trait], [' +2 bonus to Saving Throws against magic.', FACES.body]);
    const rules: ReadingRules = { ...RULES, side: 'after', beside: new Set(), labels: new Set(['level', 'ac', 'hp', 'dark sight', 'magic resistance']), labelInks: new Set(['Sans-Bold#0', 'Serif-Bold#0']) };
    const paragraphs = buildParagraphs(book.lines, rules);
    expect(paragraphs.map((paragraph) => [paragraph.kind, paragraph.lines.length])).toEqual([['stat', 1], ['entry', 1], ['entry', 1]]);
    expect(paragraphs[0]?.lines[0]?.segments.map((segment) => segment.label)).toEqual(['level', 'ac', 'hp']);
  });

  it('reads a write-up above the stat box: its labels as values, the line of its kind as a slot, its one-off notes as no abilities', () => {
    const note = { name: 'Serif-Bold', size: 8, bold: true };
    const kind = { name: 'Display-Bold', size: 7.5, color: 0x643222, bold: true };
    const book = new LineBook()
      .line(['A giant newt with pink eyes.', FACES.body])
      .line(['Speech:', note], [' Languorous belching.', FACES.body])
      .line(['Possessions:', note], [' A jade necklace, still lodged', FACES.body])
      .line(['in her belly.', FACES.body])
      .line(['Wart pus:', note], [' The warts ooze a milky pus.', FACES.body])
      .line(['Large Monstrosity—Sentient—Neutral', kind])
      .line(['Level', FACES.label], [' 8 ', FACES.body], ['AC', FACES.label], [' 15 ', FACES.body], ['HP', FACES.label], [' 44', FACES.body])
      .line(['Eat magic:', note], [' Eats spells cast into her mouth.', FACES.body]);
    const rules: ReadingRules = { ...RULES, side: 'after', beside: new Set(), labels: new Set(['level', 'ac', 'hp', 'speech', 'possessions']), labelInks: new Set(['Sans-Bold#0', 'Serif-Bold#0']) };
    const record = { id: 'r', key: 'r', name: 'Mother', nameSpan: 'p0:s0', lines: book.lines.map((_, index) => index) } as unknown as StatRecord;
    const reading = readRecord(book.lines, record, rules, '');
    expect(reading.pairs.map((pair) => [pair.label, pair.value])).toEqual([['speech', 'Languorous belching.'], ['possessions', 'A jade necklace, still lodged in her belly.'], ['level', '8'], ['ac', '15'], ['hp', '44']]);
    expect(reading.slots.map((slot) => slot.text)).toEqual(['A giant newt with pink eyes.', 'Large Monstrosity—Sentient—Neutral']);
    expect(reading.entries.map((entry) => entry.name)).toEqual(['Eat magic']);
    expect(reading.free.map((part) => part.text)).toEqual(['Wart pus: The warts ooze a milky pus.']);
  });

  it('takes an item\'s name in the entry look\'s italic as an entry before a colon, and neither a reference nor a wrapped phrase', () => {
    const trait = { name: 'Serif-Bold', size: 8, bold: true };
    const item = { name: 'Serif-BoldItalic', size: 8, bold: true, italic: true };
    const book = new LineBook()
      .line(['Level', FACES.label], [' 3 ', FACES.body], ['AC', FACES.label], [' 13', FACES.body])
      .line(['Aura:', trait], [' Any in melee suffer cold. All must', FACES.body], [' Save Versus', trait])
      .line(['Spell.', trait], [' If the save fails, they freeze.', FACES.body])
      .line(['The Rimeblade:', item], [' A longsword of ice.', FACES.body])
      .line(['Arcane Dagger', item], [' (', trait], ['p412', item], ['):', trait], [' An antique dagger. See', FACES.body])
      .line(['Blessings.', item], [' They last a year and a day.', FACES.body]);
    const rules: ReadingRules = { ...RULES, side: 'after', beside: new Set(), labels: new Set(['level', 'ac']), labelInks: new Set(['Sans-Bold#0', 'Serif-Bold#0']), entryLook: 'Serif-Bold#0' };
    const record = { id: 'r', key: 'r', name: 'Prince', nameSpan: 'p0:s0', lines: book.lines.map((_, index) => index) } as unknown as StatRecord;
    expect(readRecord(book.lines, record, rules, '').entries.map((entry) => entry.name)).toEqual(['Aura', 'The Rimeblade', 'Arcane Dagger (p412)']);
  });

  it('keeps a styled label whose value is words and a number, and a label that ends its line in a stat list', () => {
    const rules: ReadingRules = { ...RULES, side: 'after', beside: new Set(), labels: new Set(['senses', 'ac', 'hp', 'atk', 'mv', 's']) };
    const [senses] = new LineBook().line(['Senses', FACES.label], [' Passive Perception 10', FACES.body]).lines;
    expect(segmentLine(senses!, rules).map((segment) => [segment.label, segment.text.trim()])).toEqual([['senses', 'Passive Perception 10']]);
    const book = new LineBook()
      .line(['AC', FACES.label], [' 12, ', FACES.body], ['HP', FACES.label], [' 10, ', FACES.body], ['ATK', FACES.label], [' 1 greataxe +2 (1d10), ', FACES.body], ['MV', FACES.label])
      .line(['near, ', FACES.body], ['S', FACES.label], [' +2', FACES.body]);
    const record = { id: 'r', key: 'r', name: 'Berserker', nameSpan: 'p0:s0', lines: [0, 1] } as unknown as StatRecord;
    expect(readRecord(book.lines, record, rules, '').pairs.map((pair) => [pair.label, pair.value])).toEqual([['ac', '12'], ['hp', '10'], ['atk', '1 greataxe +2 (1d10)'], ['mv', 'near'], ['s', '+2']]);
    // A name listed in bold at a line's end, in a record without stat rows, is no label.
    const [listed] = new LineBook().line(['Chimera, Lamia, ', FACES.body], ['MV', FACES.label]).lines;
    expect(segmentLine(listed!, rules).map((segment) => segment.label)).toEqual([null]);
  });

  it('cuts a stat value at a label the book forgot to style, in a line of labels and in a row of stat cells', () => {
    const rules: ReadingRules = { ...RULES, side: 'after', beside: new Set(), labels: new Set(['ac', 'hp', 'atk', 'c', 'i', 'w', 'ch', 'al', 'lv']) };
    const book = new LineBook()
      .line(['AC', FACES.label], [' 16, ', FACES.body], ['HP', FACES.label], [' 20, ATK 2 claw +3 (1d6), ', FACES.body], ['C', FACES.label], [' +1, I -2, ', FACES.body], ['W', FACES.label], [' +1,', FACES.body])
      .line(['Ch', FACES.label], [' +0, AL N, ', FACES.body], ['LV', FACES.label], [' 2', FACES.body]);
    const record = { id: 'r', key: 'r', name: 'Wolf', nameSpan: 'p0:s0', lines: [0, 1] } as unknown as StatRecord;
    expect(readRecord(book.lines, record, rules, '').pairs.map((pair) => [pair.label, pair.value])).toEqual([
      ['ac', '16'], ['hp', '20'], ['atk', '2 claw +3 (1d6)'], ['c', '+1'], ['i', '-2'], ['w', '+1'], ['ch', '+0'], ['al', 'N'], ['lv', '2'],
    ]);
    // A capital in a value that is no known label stays in it.
    const [plain] = new LineBook().line(['AC', FACES.label], [' 16, ', FACES.body], ['HP', FACES.label], [' 20, DC 12 to hit', FACES.body]).lines;
    expect(segmentLine(plain!, rules, { value: 'Sans-Bold#0' }).map((segment) => segment.label)).toEqual(['ac', 'hp']);
  });

  it('attaches score numbers to the nearest slot label on their row', () => {
    const book = new LineBook().line(['Str', FACES.label], [' 10 +0 +0 ', FACES.body], ['Dex', FACES.label], [' 14 +2 +4', FACES.body]);
    const cells = scoreCells(book.lines, { ...RULES, side: 'after' }).cells;
    expect(cells.map((cell) => [cell.label, cell.numbers])).toEqual([['str', [10, 0, 0]], ['dex', [14, 2, 4]]]);
  });
  it('reads a known label with its value set apart from it in the label ink, as a box of defences prints them, and no unknown word so', () => {
    const apart = (label: string, value: string): BookLine => {
      const [line] = new LineBook().line([label, FACES.label], [value, FACES.label]).lines;
      const [head, tail] = line!.spans;
      return { ...line!, spans: [head!, { ...tail!, bbox: [tail!.bbox[0] + 30, tail!.bbox[1], tail!.bbox[2] + 30, tail!.bbox[3]] }] };
    };
    expect(segmentLine(apart('HP', '20'), RULES).map((segment) => [segment.label, segment.text])).toEqual([['hp', '20']]);
    expect(segmentLine(apart('Gold', '20'), RULES).map((segment) => segment.label)).toEqual([null]);
    expect(segmentLine(apart('HP', 'twenty'), RULES).map((segment) => segment.label)).toEqual([null]);
  });
});
