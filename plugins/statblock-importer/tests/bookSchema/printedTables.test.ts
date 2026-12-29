import { describe, expect, it } from 'vitest';
import type { StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { fieldsShownBy, flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import type { FrameCorrection, PrintedPlace } from '../../src/bookSchema/schemaTypes';
import { schemaReader } from '../../src/bookSchema/bookSchema';
import { sheetTexts } from '../../src/bookSchema/sheetWords';
import { asAtlasFile } from '../../src/ownSchema/tokenFields';
import type { DrawnOf } from '../../src/bookSchema/corrections/drawnSigns';
import type { Rect } from '../../src/geometry/rect';
import { readBySchema, type OwnRead } from '../../src/ownSchema/readBySchema';
import { BEASTS, beastPage, bold, framed, noGlyphs, plain, printed, type Set } from './printedPage';

/** Lines set as printed whose cells stand under each other: they are a table in the note. */

const OWN = { name: 'Bestiary', schema: null, pictured: false, labels: { 'hit-points': 'HP', armour: 'AC', initiative: 'Init' } };
const X = 330;
const area = (x0: number, y0: number, x1: number, y1: number): PrintedPlace => ({ page: 0, rects: [[x0, y0, x1, y1]] });
const mark = (at: PrintedPlace): FrameCorrection => ({ frame: 5, correction: { kind: 'printed', at } });
/** A line of cells, each at a place of its own. */
const cells = (y: number, own: readonly (readonly [x: number, text: string])[], size = 10): Set => ({ x: X + (own[0]?.[0] ?? 0), y, runs: own.map(([x, text]) => ({ ...plain(text, { size }), at: X + x })) });

/** The beasts' page with one more beside them, whose lines are `lines`. */
function readWith(lines: readonly Set[], marks: readonly PrintedPlace[], drawn: DrawnOf = () => []): OwnRead {
  const { lines: set, frames } = beastPage(BEASTS);
  const page = printed([...set, { x: X, y: 50, runs: [bold('Old Tusk', { size: 14, color: 0x800000 })] }, ...lines]);
  const all = [...frames, framed({ page: 0, rect: [X - 4, 48, X + 230, 400] })];
  return readBySchema(page, all, noGlyphs, OWN, marks.map(mark), schemaReader(page, all, noGlyphs, drawn));
}

/** The same with a value marked after them, its label typed. */
function readBySchemaWith(lines: readonly Set[], marks: readonly PrintedPlace[], value: PrintedPlace): OwnRead {
  const { lines: set, frames } = beastPage(BEASTS);
  const page = printed([...set, { x: X, y: 50, runs: [bold('Old Tusk', { size: 14, color: 0x800000 })] }, ...lines]);
  const all = [...frames, framed({ page: 0, rect: [X - 4, 48, X + 230, 400] })];
  return readBySchema(page, all, noGlyphs, OWN, [...marks.map(mark), { frame: 5, correction: { kind: 'value', at: value, label: 'Rend' } }]);
}

/** The values of that statblock in the order its sheet shows them, but for its name. */
function shown({ schema, statblocks }: OwnRead): unknown[] {
  const own = statblocks[5];
  const template = schema.templates.find(({ id }) => id === own?.templateId);
  return flattenReadingOrder(template?.layout.blocks ?? []).flatMap((block) => fieldsShownBy(block)).filter((key) => key !== 'name' && key !== 'image').flatMap((key) => own?.fields[key] ?? []);
}
const fieldOf = ({ schema, statblocks }: OwnRead, value: unknown): StatblockTemplate['fields'][number] | undefined => {
  const own = statblocks[5];
  const key = Object.keys(own?.fields ?? {}).find((each) => JSON.stringify(own?.fields[each]) === JSON.stringify(value));
  return schema.templates.find(({ id }) => id === own?.templateId)?.fields.find((field) => field.key === key);
};

/** All a reader sees of that statblock on its sheet. */
function shownText({ schema, statblocks }: OwnRead): string {
  const own = statblocks[5];
  const template = schema.templates.find(({ id }) => id === own?.templateId);
  return template ? sheetTexts(asAtlasFile(template), own?.fields ?? {}).join('\n') : '';
}

/** Names in two lines over large numbers, and under each first number what it is of. */
const SCORES: readonly Set[] = [
  { x: X, y: 80, runs: [bold('SCORES')] },
  cells(100, [[0, 'BODY'], [60, 'GUARD'], [120, 'QUICK']], 8), cells(109, [[0, 'SCORE'], [60, 'SCORE'], [120, 'CHECK']], 8),
  cells(122, [[4, '7'], [64, '16'], [124, '+11']], 20), cells(142, [[0, 'CLAW']], 8),
  cells(158, [[4, '2'], [64, '11'], [124, '+2']], 20), cells(178, [[0, 'TAIL']], 8),
];
const SCORED = { columns: ['BODY SCORE', 'GUARD SCORE', 'QUICK CHECK'], rows: [['7 CLAW', 16, '+11'], ['2 TAIL', 11, '+2']] };
/** What each blow does, with the third column empty in one line. */
const BLOWS: readonly Set[] = [cells(210, [[0, 'BLOW'], [60, 'HARM'], [120, 'REACH']]), cells(224, [[0, 'Claw'], [60, '8']]), cells(238, [[0, 'Tail'], [60, '4'], [120, '10']])];
const BLOWN = { columns: ['BLOW', 'HARM', 'REACH'], rows: [['Claw', 8, null], ['Tail', 4, 10]] };

describe('a stretch as printed whose lines share columns', () => {
  it('is a table with the names over their numbers, what stands under a number with it, and its title over all', () => {
    const read = readWith(SCORES, [area(X - 5, 76, X + 200, 190)]);
    expect(shown(read)).toEqual(['SCORES', SCORED]);
    expect(fieldOf(read, SCORED)).toMatchObject({ type: 'scores' });
  });

  it('leaves the heading over it on the sheet, whose entries it was', () => {
    const { lines: set, frames } = beastPage(BEASTS);
    const blows = ['Bite.', 'Pinch.', 'Spit.', 'Kick.', 'Gore.'];
    // Names that no two beasts share are the entries of their heading, which the list shows.
    const beasts = set.map((line): Set => (line.runs[0]?.text === 'Bite.' ? { ...line, runs: [bold(blows.shift() ?? '', { italic: true }), ...line.runs.slice(1)] } : line));
    const own: Set[] = [{ x: X, y: 50, runs: [bold('Old Tusk', { size: 14, color: 0x800000 })] }, { x: X, y: 68, runs: [bold('Armour'), plain('13')] }, { x: X, y: 100, runs: [bold('ACTIONS', { color: 0x800000 })] }, cells(114, [[0, 'Claw.'], [50, '+4 to hit.'], [130, 'Damage 1d6.']]), cells(126, [[0, 'Tail.'], [50, '+2 to hit.'], [130, 'Damage 1d4.']])];
    const page = printed([...beasts, ...own]);
    for (const top of [95, 112]) {
      const read = readBySchema(page, [...frames, framed({ page: 0, rect: [X - 4, 48, X + 230, 400] })], noGlyphs, OWN, [mark(area(X - 5, top, X + 220, 140))]);
      expect(Object.values(read.statblocks[5]?.fields ?? {})).toContainEqual([['Claw.', '+4 to hit.', 'Damage 1d6.'], ['Tail.', '+2 to hit.', 'Damage 1d4.']]);
      expect(shownText(read)).toContain('ACTIONS');
    }
  });

  it('keeps an empty cell empty', () => {
    expect(shown(readWith(BLOWS, [area(X - 5, 205, X + 200, 250)]))).toEqual([BLOWN]);
  });

  it('has the words of a cell that wraps in that cell', () => {
    const wrapped = [cells(100, [[0, 'BLOW'], [50, 'HARM'], [90, 'WHAT IT DOES']]), cells(116, [[0, 'Claw'], [50, '8'], [90, 'It rends what it']]), cells(128, [[90, 'has caught']]), cells(144, [[0, 'Tail'], [50, '4'], [90, 'Knocks down']])];
    expect(shown(readWith(wrapped, [area(X - 5, 95, X + 220, 160)]))).toEqual([{ columns: ['BLOW', 'HARM', 'WHAT IT DOES'], rows: [['Claw', 8, 'It rends what it has caught'], ['Tail', 4, 'Knocks down']] }]);
  });

  it('has no names where the page prints none', () => {
    const read = readWith([cells(100, [[0, 'CLAW'], [60, '8'], [120, '7']]), cells(120, [[0, 'TAIL'], [60, '4'], [120, '2']])], [area(X - 5, 95, X + 200, 135)]);
    const rows = [['CLAW', 8, 7], ['TAIL', 4, 2]];
    expect(shown(read)).toEqual(rows);
    expect(fieldOf(read, rows)).toMatchObject({ type: 'scores', header: false });
  });

  it('has a label set beside its line, a little lower, in that line', () => {
    const [first, second] = [cells(100, [[0, 'CLAW'], [60, '8'], [120, '7']], 14), cells(124, [[60, '4'], [120, '2']], 14)];
    expect(shown(readWith([first, second, cells(127, [[0, 'TAIL']])], [area(X - 5, 95, X + 200, 142)]))).toEqual([['CLAW', 8, 7], ['TAIL', 4, 2]]);
  });

  it('is lines where they share none', () => {
    const text = [cells(100, [[0, 'Lives in the reeds of the north']]), cells(114, [[0, 'and sleeps by day.']]), cells(128, [[0, 'Wary'], [150, 'Rare']])];
    expect(shown(readWith(text, [area(X - 5, 95, X + 200, 140)]))).toEqual([expect.stringMatching(/^Lives in the reeds of the north\nand sleeps by day\.\nWary\u2003+Rare$/)]);
  });
});

describe('two stretches of one statblock', () => {
  const [upper, lower] = [area(X - 5, 76, X + 200, 190), area(X - 5, 205, X + 200, 250)];

  it('are each what they are alone, in whatever order they are marked', () => {
    for (const marks of [[upper, lower], [lower, upper]]) expect(shown(readWith([...SCORES, ...BLOWS], marks))).toEqual(['SCORES', SCORED, BLOWN]);
  });

  it('are each whole also side by side', () => {
    const left = [cells(100, [[0, 'STR'], [40, 'DEX']]), cells(114, [[0, '10'], [40, '12']])];
    const right = [cells(100, [[130, 'WIT'], [170, 'LUCK']]), cells(114, [[130, '3'], [170, '4']])];
    const marks = [area(X - 5, 95, X + 70, 130), area(X + 125, 95, X + 200, 130)];
    const page = left.map((line, at): Set => ({ ...line, runs: [...line.runs, ...(right[at]?.runs ?? [])] }));
    const [one, other] = [{ columns: ['STR', 'DEX'], rows: [[10, 12]] }, { columns: ['WIT', 'LUCK'], rows: [[3, 4]] }];
    expect(shown(readWith(page, marks))).toEqual([one, other]);
    expect(shown(readWith(page, [...marks].reverse()))).toEqual([other, one]);
  });

  it('leave the first its words where the second runs into it, and are one where the second takes it whole', () => {
    expect(shown(readWith([...SCORES, ...BLOWS], [upper, area(X - 5, 155, X + 200, 250)]))).toEqual(['SCORES', SCORED, BLOWN]);
    const all = shown(readWith([...SCORES, ...BLOWS], [upper, area(X - 5, 76, X + 200, 250)]));
    expect(all[0]).toBe('SCORES');
    expect(JSON.stringify(all).match(/7 CLAW/g)).toHaveLength(1);
  });
});

describe('a stretch marked anew', () => {
  it('takes the place of one it holds most of, whose other words are lines again', () => {
    // First without the names and with the first line of what stands under it.
    const read = readWith([...SCORES, ...BLOWS], [area(X - 5, 118, X + 200, 222), area(X - 5, 76, X + 200, 190)]);
    const all = shown(read);
    expect(all).toContainEqual(SCORED);
    expect(JSON.stringify(all).match(/BLOW/g)).toHaveLength(1);
  });

  it('leaves a table its other lines where one value of it is marked by itself', () => {
    const read = readBySchemaWith([...BLOWS], [area(X - 5, 205, X + 200, 250)], area(X + 55, 222, X + 80, 236));
    expect(shown(read)).toEqual(expect.arrayContaining([{ columns: ['BLOW', 'HARM', 'REACH'], rows: [['Claw', null, null], ['Tail', 4, 10]] }]));
    expect(JSON.stringify(read.statblocks[5]?.fields)).toContain('8');
  });
});

describe('a sign the page draws between two words', () => {
  const lines = [cells(100, [[0, 'CLAW'], [60, '8'], [120, '7']], 12), cells(120, [[0, 'TAIL'], [60, '4'], [120, '2']], 12)];
  const sign = (x: number, y: number): Rect => [X + x, y, X + x + 6, y + 6];
  const drawn: DrawnOf = (page) => (page === 0 ? [sign(90, 103), sign(90, 123), [X - 6, 95, X + 200, 140], [X + 20, 111, X + 118, 112]] : []);

  it('is shown as missing in the place it has, and doubted', () => {
    const read = readWith(lines, [area(X - 5, 95, X + 200, 140)], drawn);
    expect(shown(read)).toEqual([['CLAW', 8, '\u25c6', 7], ['TAIL', 4, '\u25c6', 2]]);
    expect(read.statblocks[5]?.doubts.map(({ kind }) => kind)).toContain('print-drawn');
  });

  it('is shown so between two numbers without a mark by the user as well', () => {
    const read = readWith(lines, [], drawn);
    expect(shown(read)).toEqual(shown(readWith(lines, [area(X - 5, 95, X + 200, 140)], drawn)));
    expect(read.statblocks[5]?.doubts.map(({ kind }) => kind)).toContain('print-drawn');
  });

  it('is asked for only where two numbers stand side by side', () => {
    const plainly = [cells(100, [[0, 'CLAW'], [60, '8'], [120, 'REACH']], 12), cells(120, [[0, 'TAIL'], [60, '4'], [120, 'SWEEP']], 12)];
    const read = readWith(plainly, [], () => { throw new Error('No two numbers stand side by side.'); });
    expect(shownText(read)).toContain('CLAW');
  });
});

describe('a table the reading cannot tell the names of', () => {
  it('is written as the user would have marked it, before any mark', () => {
    const read = readWith(SCORES, []);
    expect(shown(read)).toEqual(['SCORES', SCORED]);
    expect(shown(read)).toEqual(shown(readWith(SCORES, [area(X - 5, 76, X + 200, 190)])));
  });

  it('leaves the fields of the other statblocks as they are', () => {
    const [own, without] = [readWith(SCORES, []), readWith([], [])];
    expect(own.statblocks.slice(0, 5).map(({ fields }) => fields)).toEqual(without.statblocks.slice(0, 5).map(({ fields }) => fields));
  });
});

describe('a number under its name', () => {
  it('says first where the number stands, which is the piece of the page shown beside it', () => {
    const read = readWith([cells(100, [[0, 'Hit Points'], [80, 'Armour'], [140, 'Speed']]), cells(114, [[0, '31'], [80, '14'], [140, '40']])], []);
    const [first] = read.statblocks[5]?.regions?.['hp'] ?? [];
    expect(read.statblocks[5]?.fields['hp']).toBe(31);
    expect(first?.[1]).toBeGreaterThanOrEqual(113);
  });
});
