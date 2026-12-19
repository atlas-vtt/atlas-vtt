import { describe, expect, it } from 'vitest';
import type { BookLine, Detection, StatRecord, Variant } from '../../src/detect/detectTypes';
import { boxedRecords, boxFramed, withTaughtRecords } from '../../src/textReader/teach/boxes/boxedRecords';
import { partsOfLines } from '../../src/textReader/teach/boxes/recordParts';
import { FACES, LineBook } from '../support/bookLines';
import { record } from '../support/jobFixtures';

const SMALL_NAME = { ...FACES.name, size: 11 };

/** Two invented statblocks on page 0, one a column on page 1, and a lone heading. */
function book(): LineBook {
  return new LineBook()
    .line(['Bog Lurker', FACES.name]).line(['HP 6 Morale 7', FACES.body]).line(['Claws d6', FACES.body]).gap(20)
    .line(['Ash Moth Swarm', SMALL_NAME]).line(['HP 3 Morale 5', FACES.body]).gap(20)
    .page(1).line(['Gloom Hound', FACES.name]).line(['HP 9 Morale 8', FACES.body])
    .column(1).line(['Bite d8', FACES.body]).line(['Special: howls.', FACES.body]);
}

const KIND: Variant = { id: 'v1', shape: 'block', start: 'Display-Bold|14|8c2220', signature: [], records: 1, statblock: true, reasons: [] };

function detection(records: readonly StatRecord[], variants: readonly Variant[]): Detection {
  return { records, others: [], variants, labels: { lead: [], beside: ['hp'], side: 'after', styles: [] }, starts: { votes: [], ranked: [], promoted: [] } };
}

const boxOf = (lines: readonly BookLine[]): { parts: ReturnType<typeof partsOfLines> } => ({ parts: partsOfLines(lines) });

describe('boxedRecords', () => {
  it('makes a box where no record is a record of its own: the lines inside its parts in their order, its name the first, a kind of its own where none is set in that look', () => {
    const { lines } = book();
    const records = boxedRecords(lines, [], detection([], []), [boxOf(lines.slice(0, 3))]);
    expect(records[0]).toMatchObject({ name: 'Bog Lurker', nameLines: [0], lines: [1, 2], variant: 'boxed1', shape: 'block', pages: [0] });
  });

  it('follows a statblock across columns part by part, as the user boxed it', () => {
    const { lines } = book();
    const parts = [...partsOfLines(lines.slice(5, 7)), ...partsOfLines(lines.slice(7, 9))];
    expect(boxedRecords(lines, [], detection([], []), [{ parts }])[0]).toMatchObject({ name: 'Gloom Hound', nameLines: [5], lines: [6, 7, 8], pages: [1] });
  });

  it('gives a box the kind detection gave names set in its face and colour, whatever their size', () => {
    const { lines } = book();
    expect(boxedRecords(lines, [], detection([], [KIND]), [boxOf(lines.slice(3, 5))])[0]?.variant).toBe('v1');
  });

  it('gives a box that starts at the name of a record it does not cover that record\'s name and kind', () => {
    const { lines } = book();
    const swollen = record(0, { id: lines[0]?.spans[0]?.id ?? '', variant: 'v7', nameLines: [0], lines: [1, 2, 3, 4] });
    expect(boxedRecords(lines, [], detection([swollen], [KIND]), [boxOf(lines.slice(0, 2))])[0]).toMatchObject({ id: swollen.id, variant: 'v7', lines: [1] });
  });

  it('makes no record of a box that holds no text, nor a second of the same name', () => {
    const { lines } = book();
    const empty = { parts: [{ page: 4, rect: [0, 0, 100, 100] as const }] };
    const first = boxOf(lines.slice(0, 3));
    expect(boxedRecords(lines, [], detection([], []), [empty, first, boxOf(lines.slice(0, 2))]).map((each) => each?.name ?? null)).toEqual([null, 'Bog Lurker', null]);
  });
});

describe('boxFramed', () => {
  const sectioned = (): LineBook => new LineBook()
    .line(['Bog Lurker', FACES.name]).line(['HP 6 Morale 7', FACES.body]).line(['Actions', FACES.head]).line(['Claws d6', FACES.body]).gap(20)
    .line(['Ash Moth', FACES.name]).line(['HP 3 Morale 5', FACES.body]);
  const labels = [[], ['hp'], [], [], [], ['hp']];

  it('reads a record detection started at a section heading inside the box as the box frames it, under the box\'s name, in the record\'s place and kind', () => {
    const { lines } = sectioned();
    const actions = record(0, { id: 'actions', key: 'v3:actions:1', variant: 'v3', nameLines: [2], lines: [3, 4, 5] });
    expect(boxFramed(lines, labels, actions, boxOf(lines.slice(0, 4)))).toMatchObject({ id: 'actions', key: 'v3:actions:1', variant: 'v3', name: 'Bog Lurker', nameLines: [0], lines: [1, 2, 3] });
  });

  it('leaves a record detection named by the box\'s name as it is', () => {
    const { lines } = sectioned();
    const named = record(0, { id: lines[0]?.spans[0]?.id ?? '', variant: 'v1', nameLines: [0], lines: [1, 2, 3] });
    expect(boxFramed(lines, labels, named, boxOf(lines.slice(0, 4)))).toBeNull();
  });

  it('cuts a slot tail that holds a label of the Book from the name of a record detection named by the box\'s name', () => {
    const { lines } = new LineBook().line(['Bog Lurker (Level 2)', FACES.name]).line(['HP 6 Level 2', FACES.body]).line(['Claws d6', FACES.body]);
    const named = record(0, { id: lines[0]?.spans[0]?.id ?? '', variant: 'v1', name: 'Bog Lurker (Level 2)', nameLines: [0], lines: [1, 2] });
    expect(boxFramed(lines, [[], ['hp', 'level'], []], named, boxOf(lines))).toMatchObject({ id: named.id, name: 'Bog Lurker', nameLines: [0], lines: [1, 2] });
  });
});

describe('withTaughtRecords', () => {
  it('reads a taught record in the place of the record of its name and the others after detection\'s, each new kind a statblock kind set in its name\'s look', () => {
    const { lines } = book();
    const serif: Variant = { ...KIND, start: 'Serif|12|000000' };
    const swollen = record(0, { id: lines[0]?.spans[0]?.id ?? '', variant: 'v1', nameLines: [0], lines: [1, 2, 3, 4] });
    const other = record(1, { id: 'elsewhere' });
    const detected = detection([swollen, other], [serif]);
    const [cut, lone] = boxedRecords(lines, [], detected, [boxOf(lines.slice(0, 2)), boxOf(lines.slice(5, 7))]);
    if (!cut || !lone) throw new Error('both boxes hold text');
    const read = withTaughtRecords(lines, detected, [cut, lone]);
    expect(read.records).toEqual([cut, other, lone]);
    expect(read.variants).toMatchObject([serif, { id: 'boxed1', start: lines[5]?.look, records: 1, statblock: true }]);
  });

  it('leaves detection as it is with nothing taught', () => {
    const plain = detection([record(0)], [KIND]);
    expect(withTaughtRecords(book().lines, plain, [])).toBe(plain);
  });
});
