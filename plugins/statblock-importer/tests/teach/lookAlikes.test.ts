import { describe, expect, it } from 'vitest';
import type { BookLine, Detection, StatRecord, Variant } from '../../src/detect/detectTypes';
import { boxedRecords, withTaughtRecords } from '../../src/textReader/teach/boxes/boxedRecords';
import type { BoxBook, BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf, learnFromBoxes } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { lookAlikes, nameFaces, runsOver } from '../../src/textReader/teach/boxes/lookAlikes';
import { partsOfLines } from '../../src/textReader/teach/boxes/recordParts';
import { FACES, LineBook } from '../support/bookLines';
import { record } from '../support/jobFixtures';

const NONE: Detection = {
  records: [], others: [], variants: [],
  labels: { lead: [], beside: [], side: 'after', styles: [] },
  starts: { votes: [], ranked: [], promoted: [] },
};

/** An invented creature: its name in the display face, a stat line, a Special line and a line of prose. */
function creature(book: LineBook, name: string, hp: number): void {
  book.line([name, FACES.name])
    .line(['HP:', FACES.label], [` ${hp} `, FACES.body], ['Morale:', FACES.label], [' 7', FACES.body])
    .line(['Special:', FACES.label], [' Bites twice when cornered.', FACES.body])
    .line(['It lives in the made-up marshes of this test.', FACES.body])
    .gap(12);
}

/** A bestiary of invented creatures over two pages, with a chapter heading in the creatures' name face over prose. */
function bestiary(): LineBook {
  const book = new LineBook();
  creature(book, 'Marsh Goblin', 6);
  creature(book, 'Reed Wraith', 15);
  creature(book, 'Bog Troll', 32);
  book.page(1);
  book.line(['On Travel', FACES.name]);
  for (const text of ['Travellers lose time in the marsh.', 'The GM rolls for weather each day.', 'Rain slows them, and fog hides the path.', 'A table of the leeches they meet follows.']) book.line([text, FACES.body]);
  book.line(['HP:', FACES.label], [' 3 ', FACES.body], ['Morale:', FACES.label], [' 5', FACES.body]).gap(12);
  creature(book, 'Mud Hound', 9);
  creature(book, 'Fen Witch', 11);
  return book;
}

function boxOf(lines: readonly BookLine[], name: string, count = 3): BoxedStatblock {
  const start = lines.findIndex((line) => line.text === name);
  return { parts: partsOfLines(lines.slice(start, start + count)) };
}

/** The records of the boxes, and the look-alikes of them. */
function taught(book: BoxBook, boxes: readonly BoxedStatblock[], rejected: readonly BoxedStatblock[] = []): { boxed: StatRecord[]; found: StatRecord[] } {
  const boxed = boxedRecords(book.lines, book.labels, book.detection, boxes).flatMap((record) => record ?? []);
  return { boxed, found: lookAlikes(book, boxed, rejected) };
}

describe('lookAlikes', () => {
  it('finds every place that starts as a statblock boxed where detection found nothing starts, of its kind', () => {
    const { lines } = bestiary();
    const made = taught(boxBookOf(lines, NONE), [boxOf(lines, 'Reed Wraith')]);
    expect(made.boxed.map((record) => record.name)).toEqual(['Reed Wraith']);
    expect(made.found.map((record) => record.name)).toEqual(['Marsh Goblin', 'Bog Troll', 'Mud Hound', 'Fen Witch']);
    expect(made.found.every((record) => record.detection.score < 1 && record.variant === made.boxed[0]?.variant)).toBe(true);
  });

  it('starts nothing at a heading in the name face whose labels stand further under it than the boxed statblocks set theirs', () => {
    const { lines } = bestiary();
    expect(taught(boxBookOf(lines, NONE), [boxOf(lines, 'Marsh Goblin')]).found.map((record) => record.name)).not.toContain('On Travel');
  });

  it('ends a found record at the next name and leaves out one a statblock the user said is none covers', () => {
    const { lines } = bestiary();
    const book = boxBookOf(lines, NONE);
    const troll = taught(book, [boxOf(lines, 'Marsh Goblin')]).found.find((record) => record.name === 'Bog Troll');
    expect(troll?.lines.map((index) => lines[index]?.text)).toEqual(['HP: 32 Morale: 7', 'Special: Bites twice when cornered.', 'It lives in the made-up marshes of this test.']);
    expect(taught(book, [boxOf(lines, 'Marsh Goblin')], [boxOf(lines, 'Bog Troll')]).found.map((record) => record.name)).not.toContain('Bog Troll');
  });

  it('does not run on across a page break after a line that ends a sentence', () => {
    const book = new LineBook();
    creature(book, 'Marsh Goblin', 6);
    creature(book, 'Reed Wraith', 15);
    book.page(1).line(['Boats are rare in the marsh.', FACES.body]).gap(12);
    creature(book, 'Bog Troll', 32);
    const wraith = taught(boxBookOf(book.lines, NONE), [boxOf(book.lines, 'Marsh Goblin')]).found.find((record) => record.name === 'Reed Wraith');
    expect(wraith?.pages).toEqual([0]);
  });

  it('runs on past a section heading the boxed statblocks hold under their names, though detection starts a kind in its look', () => {
    const book = new LineBook();
    for (const [name, hp] of [['Marsh Goblin', 6], ['Reed Wraith', 15], ['Bog Troll', 32], ['Mud Hound', 9]] as const) {
      if (name === 'Bog Troll') book.page(1);
      book.line([name, FACES.name])
        .line(['HP:', FACES.label], [` ${hp} `, FACES.body], ['Morale:', FACES.label], [' 7', FACES.body])
        .line(['Actions', FACES.head])
        .line(['Bite. It bites twice when cornered.', FACES.body])
        .gap(12);
    }
    const heads = book.lines[2]?.look ?? '';
    const sections: Variant = { id: 'v1', shape: 'block', start: heads, signature: [], records: 4, statblock: true, reasons: [] };
    const made = taught(boxBookOf(book.lines, { ...NONE, variants: [sections] }), [boxOf(book.lines, 'Marsh Goblin', 4)]);
    expect(made.found.map((record) => record.lines.map((index) => book.lines[index]?.text))).toEqual(
      [15, 32, 9].map((hp) => [`HP: ${hp} Morale: 7`, 'Actions', 'Bite. It bites twice when cornered.']),
    );
  });

  it('finds nothing without a box', () => {
    const { lines } = bestiary();
    expect(lookAlikes(boxBookOf(lines, NONE), [], [])).toEqual([]);
  });
});

describe('learnFromBoxes with look-alikes', () => {
  it('offers the places found less sure than a box and hands their records on, read beside detection as a statblock kind', () => {
    const { lines } = bestiary();
    const learning = learnFromBoxes(boxBookOf(lines, NONE), [boxOf(lines, 'Reed Wraith')], []);
    expect(learning.candidates.map((candidate) => candidate.certainty)).toEqual([0.5, 1, 0.5, 0.5, 0.5]);
    const detection = withTaughtRecords(lines, NONE, learning.records ?? []);
    expect(detection.records).toHaveLength(5);
    expect(detection.variants).toMatchObject([{ id: 'boxed1', statblock: true, records: 5 }]);
  });
});

/** Five invented creatures, the last two on page 1; each takes lines name, stats, Special, prose. */
function five(): LineBook {
  const book = new LineBook();
  for (const [name, hp] of [['Marsh Goblin', 6], ['Reed Wraith', 15], ['Bog Troll', 32]] as const) creature(book, name, hp);
  book.page(1);
  for (const [name, hp] of [['Mud Hound', 9], ['Fen Witch', 11]] as const) creature(book, name, hp);
  return book;
}

/** Detection that found the goblin, and the wraith run on over the troll. */
function detected(lines: readonly BookLine[], wraith: readonly number[] = [5, 6, 7, 8, 9, 10, 11]): Detection {
  const kind: Variant = { id: 'v1', shape: 'block', start: lines[0]?.look ?? '', signature: ['hp', 'morale'], records: 2, statblock: true, reasons: [] };
  const sure = { score: 0.9, reasons: [] };
  const goblin = record(0, { id: 'goblin', name: 'Marsh Goblin', nameLines: [0], lines: [1, 2, 3], detection: sure });
  const swollen = record(0, { id: 'wraith', name: 'Reed Wraith', nameLines: [4], lines: [...wraith], detection: sure });
  return { ...NONE, records: [goblin, swollen], variants: [kind], labels: { lead: ['hp', 'morale', 'special'], beside: [], side: 'after', styles: [] } };
}

describe('runsOver', () => {
  it('tells a record that runs on over another statblock\'s name or holds a label on two lines from one that does not', () => {
    const { lines } = five();
    const book = boxBookOf(lines, detected(lines));
    const faces = nameFaces(book, []);
    const [goblin, swollen] = book.detection.records;
    if (!goblin || !swollen) throw new Error('two records');
    expect(runsOver(book, goblin, faces)).toBe(false);
    expect(runsOver(book, swollen, faces)).toBe(true);
    expect(runsOver(book, { ...swollen, lines: [5, 6, 7, 8] }, faces)).toBe(true);
    expect(runsOver(book, { ...swollen, lines: [5, 6, 7, 9] }, faces)).toBe(true);
  });
});

describe('learnFromBoxes with a record that runs over another', () => {
  it('parts it into the statblocks the boxed ones tell apart, and asks about the least sure', () => {
    const { lines } = five();
    const { candidates, next } = learnFromBoxes(boxBookOf(lines, detected(lines)), [boxOf(lines, 'Marsh Goblin'), boxOf(lines, 'Mud Hound')], []);
    expect(candidates.map((candidate) => lines.filter((line) => candidate.parts.some((part) => part.page === line.page && line.bbox[1] >= part.rect[1] && line.bbox[3] <= part.rect[3]))[0]?.text)).toEqual(['Marsh Goblin', 'Reed Wraith', 'Bog Troll', 'Mud Hound', 'Fen Witch']);
    expect(next?.certainty).toBe(0.5);
  });
});
