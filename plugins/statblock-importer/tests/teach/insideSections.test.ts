import { describe, expect, it } from 'vitest';
import type { BookLine, Detection, StatRecord } from '../../src/detect/detectTypes';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { sectionsOf, withSections } from '../../src/textReader/teach/boxes/insideSections';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { partsOfLines } from '../../src/textReader/teach/boxes/recordParts';
import { FACES, LineBook } from '../support/bookLines';
import { record } from '../support/jobFixtures';

/** Invented creatures, each a name, a stat line and an "Abilities" heading over its abilities. */
function bestiary(prose = false): LineBook {
  const book = new LineBook();
  for (const [name, hp] of [['Marsh Goblin', 6], ['Reed Wraith', 15], ['Bog Troll', 32]] as const) {
    book.line([name, FACES.name])
      .line(['HP:', FACES.label], [` ${hp} `, FACES.body], ['Morale:', FACES.label], [' 7', FACES.body])
      .line(['Abilities', FACES.head])
      .line(['Bite.', FACES.entry], [' It bites twice when cornered.', FACES.body])
      .line(['Wail.', FACES.entry], [' It wails at night.', FACES.body]);
    if (prose) book.line(['Travellers tell of it in the made-up marshes.', FACES.lede]);
    book.gap(12);
  }
  return book;
}

/** Detection as it reads such a book: each creature a record up to its heading, each heading a record of another kind. */
function detected(lines: readonly BookLine[], sectionLines = 2): { detection: Detection; creatures: StatRecord[]; headings: StatRecord[] } {
  const at = (text: string): number[] => lines.flatMap((line) => (line.text === text ? [line.index] : []));
  const creatures = at('Marsh Goblin').concat(at('Reed Wraith'), at('Bog Troll')).map((name) => record(0, { id: `c${name}`, name: lines[name]?.text ?? '', nameLines: [name], lines: [name + 1] }));
  const headings = at('Abilities').map((name) => record(0, { id: `h${name}`, name: 'Abilities', variant: 'v2', nameLines: [name], lines: Array.from({ length: sectionLines }, (_, at) => name + 1 + at) }));
  const detection: Detection = {
    records: creatures, others: headings, variants: [],
    labels: { lead: [], beside: [], side: 'after', styles: [] },
    starts: { votes: [], ranked: [], promoted: [] },
  };
  return { detection, creatures, headings };
}

function boxOf(lines: readonly BookLine[], name: string): BoxedStatblock {
  const start = lines.findIndex((line) => line.text === name);
  return { parts: partsOfLines(lines.slice(start, start + 5)) };
}

const texts = (lines: readonly BookLine[], indices: readonly number[]): string[] => indices.map((index) => lines[index]?.text ?? '');

describe('sections printed inside statblocks', () => {
  it('learns the look of a record started inside a box below its name, never the look of the name', () => {
    const { lines } = bestiary();
    const { detection, creatures, headings } = detected(lines);
    const book = boxBookOf(lines, detection);
    const looks = sectionsOf(book, [...creatures, ...headings], [boxOf(lines, 'Reed Wraith')]);
    expect([...looks.looks]).toEqual([lines.find((line) => line.text === 'Abilities')?.look]);
    expect(sectionsOf(book, [...creatures, ...headings], []).looks).toEqual(new Set());
  });

  it('carries every statblock record on over the section that starts right after it, boxed or not', () => {
    const { lines } = bestiary();
    const { detection, creatures, headings } = detected(lines);
    const book = boxBookOf(lines, detection);
    const looks = sectionsOf(book, [...creatures, ...headings], [boxOf(lines, 'Reed Wraith')]);
    const framed = withSections(lines, creatures, [...creatures, ...headings], looks, () => false);
    expect(framed.map((each) => texts(lines, each.lines))).toEqual(creatures.map((creature) => [texts(lines, creature.lines)[0], 'Abilities', expect.stringContaining('Bite.'), expect.stringContaining('Wail.')]));
    expect(framed.map((each) => each.id)).toEqual(creatures.map((creature) => creature.id));
  });

  it('stops a section at the first line another record claims', () => {
    const { lines } = bestiary();
    const { detection, creatures, headings } = detected(lines);
    const looks = sectionsOf(boxBookOf(lines, detection), [...creatures, ...headings], [boxOf(lines, 'Marsh Goblin')]);
    const wail = new Set(lines.flatMap((line) => (line.text.startsWith('Wail.') ? [line.index] : [])));
    const [goblin] = withSections(lines, creatures, [...creatures, ...headings], looks, (index) => wail.has(index));
    expect(texts(lines, goblin?.lines ?? [])).toEqual([texts(lines, creatures[0]?.lines ?? [])[0], 'Abilities', expect.stringContaining('Bite.')]);
  });

  it('stops a section at a line set in a face no box holds', () => {
    const { lines } = bestiary(true);
    const { detection, creatures, headings } = detected(lines, 3);
    const looks = sectionsOf(boxBookOf(lines, detection), [...creatures, ...headings], [boxOf(lines, 'Bog Troll')]);
    const framed = withSections(lines, creatures, [...creatures, ...headings], looks, () => false);
    expect(framed.map((each) => texts(lines, each.lines).at(-1))).toEqual(creatures.map(() => expect.stringContaining('Wail.')));
  });

  it('leaves a record as detected where no box holds a heading', () => {
    const { lines } = bestiary();
    const { creatures, headings } = detected(lines);
    expect(withSections(lines, creatures, [...creatures, ...headings], { looks: new Set(), faces: new Set() }, () => false)).toEqual(creatures);
  });
});
