import { describe, expect, it } from 'vitest';
import type { Detection, StatRecord } from '../../src/detect/detectTypes';
import { kindLines } from '../../src/textReader/teach/boxes/boxKindLine';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { FACES, LineBook, type Run } from '../support/bookLines';
import { record } from '../support/jobFixtures';

const KIND = { name: 'Serif-Bold', size: 9, color: 0x643222, bold: true };

/** Invented statblocks, each a name, the lines under it and a stat line; records of one kind. */
function boxed(...statblocks: readonly (readonly Run[])[]): ReturnType<typeof kindLines> {
  const book = new LineBook();
  const records: StatRecord[] = statblocks.map((under, index) => {
    const first = book.lines.length;
    book.line([`Creature ${index}`, FACES.name]);
    for (const run of under) book.line(run);
    book.line(['HP:', FACES.label], [' 12', FACES.body]).gap(14);
    const lines = Array.from({ length: under.length + 1 }, (_, line) => first + 1 + line);
    return record(index, { nameLines: [first], lines });
  });
  const detection: Detection = {
    records, others: [], variants: [],
    labels: { lead: ['hp'], beside: [], side: 'after', styles: ['Sans-Bold#0'] },
    starts: { votes: [], ranked: [], promoted: [] },
  };
  return kindLines(boxBookOf(book.lines, detection), records);
}

describe('kindLines', () => {
  it('binds the line under the name that names a size or an alignment to the field of creature type, in the shape most boxes set it', () => {
    const line = boxed([['Medium Beast—Neutral', KIND]], [['Large Spirit—Chaotic', KIND]], [['Small Half-Spirit—Neutral', KIND]]).get('v1');
    expect(line).toMatchObject({ nth: 0, target: { meaning: 'creature-type' }, shape: 'title|words|—' });
  });

  it('takes the kind line after a printed head set in the same look', () => {
    expect(boxed([['Combat Stats', KIND], ['Large Spirit—Chaotic', KIND]]).get('v1')).toMatchObject({ nth: 1 });
  });

  it('binds no line that names neither a size nor an alignment, nor an italic one', () => {
    expect(boxed([['Forest Dweller—Pack Hunter', KIND]]).size).toBe(0);
    expect(boxed([['Medium beast, neutral', FACES.lede]]).size).toBe(0);
  });
});
