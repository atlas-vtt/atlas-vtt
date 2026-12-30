import { describe, expect, it } from 'vitest';
import { readSchema, type SchemaRead } from '../../src/bookSchema/bookSchema';
import { bookTemplates, type BookTemplates } from '../../src/bookSchema/bookTemplates';
import { withStretched } from '../../src/bookSchema/stretchedSheets';
import { fieldsShownBy, flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import { asAtlasFile } from '../../src/ownSchema/tokenFields';
import { readBySchema } from '../../src/ownSchema/readBySchema';
import { printedBy } from '../../src/bookSchema/corrections/asPrinted';
import type { Draft } from '../../src/bookSchema/drafts';
import { frameRows, wordsOf } from '../../src/bookSchema/frameWords';
import { textOf } from '../../src/bookSchema/printedLines';
import type { FrameCorrection, PrintedPlace, SchemaCorrection } from '../../src/bookSchema/schemaTypes';
import { BEASTS, beastPage, bold, framed, noGlyphs, plain, printed, type Set } from './printedPage';

const EM = '\u2003';
const on = (frame: number, correction: SchemaCorrection): FrameCorrection => ({ frame, correction });
/** What a drag over this part of the page marks. */
const area = (x0: number, y0: number, x1: number, y1: number): PrintedPlace => ({ page: 0, rects: [[x0, y0, x1, y1]] });
const asPrinted = (at: PrintedPlace, frame = 0): FrameCorrection => on(frame, { kind: 'printed', at });
const said = (read: SchemaRead, frame = 0): string[] => ((read.stretched.get(frame) ?? read.blocks[frame])?.items ?? []).map((item) => [item.label, item.value].filter(Boolean).join('|'));
const sheets = (read: SchemaRead): BookTemplates => withStretched(bookTemplates('Book', read.blocks, {}, () => 0.5, read.tokens), read.stretched, () => 0.5);
const wordsIn = (texts: readonly string[]): string[] => texts.flatMap((text) => text.match(/[\p{L}\p{N}]+/gu) ?? []).sort();

/** The beasts' page with two columns of lines at the foot of the first one's frame. */
function withColumns(): { lines: Set[]; frames: { readonly parts: readonly { page: number; rect: readonly [number, number, number, number] }[] }[] } {
  const { lines, frames } = beastPage(BEASTS);
  const column = (x: number, texts: readonly string[]): Set[] => texts.map((text, at) => ({ x, y: 720 + at * 12, runs: [plain(text)] }));
  const foot = [{ x: 50, y: 700, runs: [bold('Old Tusk', { size: 14, color: 0x800000 })] }, ...column(50, ['Roots in the', 'mud for worms', 'and mice.']), ...column(180, ['Sleeps by day', 'under a fallen', 'oak.'])];
  return { lines: [...lines, ...foot], frames: [...frames, framed({ page: 0, rect: [48, 698, 300, 760] })] };
}

describe('a stretch as printed', () => {
  const { lines, frames } = beastPage(BEASTS);
  const page = printed(lines);
  const plainly = readSchema(page, frames, noGlyphs);
  const rowsOf = (...texts: readonly string[]): ReturnType<typeof frameRows> => frameRows([printed(texts.map((text, at) => ({ x: 50, y: 50 + at * 14, runs: [plain(text)] }))).map((line) => wordsOf(line, noGlyphs))]);

  it('stands in the note as the lines of the page, in their place, and nothing else changes', () => {
    const read = readSchema(page, frames, noGlyphs, [asPrinted(area(48, 66, 230, 104))]);
    expect(said(read)).toEqual(['Marsh Hound', 'Armour 13 (hide)', 'Hit Points 9 (2d8)', 'Speed 40 ft.', ...said(plainly).slice(4)]);
    expect(read.blocks).toEqual(plainly.blocks);
    expect(read.tokens).toEqual(plainly.tokens);
    expect(read.changed).toEqual([[0]]);
  });

  it('is taken back by leaving it out', () => {
    expect(readSchema(page, frames, noGlyphs, [])).toEqual(plainly);
  });

  it('leaves the sheet of its kind as it is, but for a line no other statblock has a value in', () => {
    const own = { name: 'Bestiary', schema: null, pictured: false, labels: { 'hit-points': 'HP', armour: 'AC', initiative: 'Init' } };
    const [without, read] = [[], [asPrinted(area(48, 78, 230, 104))]].map((marks) => readBySchema(page, frames, noGlyphs, { ...own, schema: null }, marks));
    expect(read?.statblocks.slice(1).map(({ fields }) => fields)).toEqual(without?.statblocks.slice(1).map(({ fields }) => fields));
    const [sheet, before] = [read, without].map((each) => each?.schema.templates[0]);
    const more = sheet?.fields.filter(({ key }) => !before?.fields.some((field) => field.key === key)) ?? [];
    expect(more.map(({ type }) => type)).toEqual(['markdown']);
    expect(sheet?.fields.filter((field) => !more.includes(field))).toEqual(before?.fields);
    const isMore = (key: string): boolean => more.some((field) => field.key === key);
    const blocks = flattenReadingOrder(asAtlasFile(sheet!).layout.blocks);
    expect(blocks.filter((block) => fieldsShownBy(block).some(isMore)).map(({ showWhen }) => showWhen)).toEqual([{ field: more[0]?.key, is: 'present' }]);
    expect(blocks.filter((block) => !fieldsShownBy(block).some(isMore)).map(({ id: _id, ...block }) => block)).toEqual(flattenReadingOrder(asAtlasFile(before!).layout.blocks).map(({ id: _id, ...block }) => block));
    expect(read?.statblocks[0]?.fields).toEqual({ name: 'Marsh Hound', hp: 9, ac: 13, ac_printed: '13 (hide)', actions: without?.statblocks[0]?.fields.actions, [more[0]?.key ?? '']: 'Hit Points 9 (2d8)\nSpeed 40 ft.' });
  });

  it('lets the user point at a token\u2019s number inside it, and stays whole', () => {
    const marks = [asPrinted(area(48, 66, 230, 104)), on(0, { kind: 'role', role: 'initiative', at: area(80, 92, 92, 102) })];
    const read = readSchema(page, frames, noGlyphs, marks);
    expect(read.tokens[0]?.initiative?.value).toBe('40');
    expect(said(read)).toContain('Speed 40 ft.');
  });

  it('leaves the name over the sheet where the drag runs over it', () => {
    const read = readSchema(page, frames, noGlyphs, [asPrinted(area(40, 40, 240, 140))]);
    expect(said(read)).toEqual(['Marsh Hound', 'Armour 13 (hide)', 'Hit Points 9 (2d8)', 'Speed 40 ft.', 'ACTIONS', 'Bite. +4 to hit. Damage 1d6+2.']);
  });

  it('holds every word once, whatever is marked and in whatever order', () => {
    const areas = [area(48, 66, 90, 104), area(70, 78, 230, 140), area(48, 40, 230, 70), area(100, 100, 130, 130)];
    for (const first of areas) for (const second of areas) {
      const read = readSchema(page, frames, noGlyphs, [asPrinted(first), asPrinted(second)]);
      expect(wordsIn(said(read))).toEqual(wordsIn(said(plainly)));
      const { statblocks } = sheets(read);
      expect(JSON.stringify(statblocks[0]?.fields)).toContain('1d6+2');
    }
  });

  it('gives way to a value marked inside it later', () => {
    const read = readSchema(page, frames, noGlyphs, [asPrinted(area(48, 66, 230, 104)), on(0, { kind: 'value', at: area(80, 92, 230, 104), label: 'Pace' })]);
    expect(said(read)).toEqual(['Marsh Hound', 'Armour 13 (hide)', 'Hit Points 9 (2d8)', 'Speed', 'Pace|40 ft.', ...said(plainly).slice(4)]);
  });

  describe('of columns side by side', () => {
    const { lines: set, frames: around } = withColumns();
    const pageOf = printed(set);
    const [left, right] = [area(45, 715, 140, 760), area(175, 715, 290, 760)];

    it('is the one column alone where one is marked', () => {
      const read = readSchema(pageOf, around, noGlyphs, [asPrinted(right, 5)]);
      expect(said(read, 5).slice(-3)).toEqual(['Sleeps by day', 'under a fallen', 'oak.']);
      expect(wordsIn(said(read, 5))).toEqual(wordsIn(said(readSchema(pageOf, around, noGlyphs), 5)));
    });

    it('stands one after the other where both are, in the order they were marked', () => {
      const [first, second] = [['Roots in the', 'mud for worms', 'and mice.'], ['Sleeps by day', 'under a fallen', 'oak.']];
      const marked = (...marks: readonly PrintedPlace[]): string[] => said(readSchema(pageOf, around, noGlyphs, marks.map((at) => asPrinted(at, 5))), 5).slice(1);
      expect(marked(left, right)).toEqual([...first, ...second]);
      expect(marked(right, left)).toEqual([...second, ...first]);
    });

    it('stands over what is under it, marked later or not', () => {
      const [head, foot] = [area(45, 715, 290, 732), area(45, 733, 290, 760)];
      expect(said(readSchema(pageOf, around, noGlyphs, [foot, head].map((at) => asPrinted(at, 5))), 5)).toEqual(said(readSchema(pageOf, around, noGlyphs, [head, foot].map((at) => asPrinted(at, 5))), 5));
    });

    it('is a table of the two where the drag takes both', () => {
      const read = readSchema(pageOf, around, noGlyphs, [asPrinted(area(45, 715, 290, 760), 5)]);
      expect(read.stretched.get(5)?.items[1]?.grid).toEqual({ columns: null, rows: [['Roots in the', 'Sleeps by day'], ['mud for worms', 'under a fallen'], ['and mice.', 'oak.']] });
    });

    it('keeps the cells of a line that stands alone visibly apart', () => {
      expect(said(readSchema(pageOf, around, noGlyphs, [asPrinted(area(45, 715, 290, 732), 5)]), 5)).toContainEqual(expect.stringMatching(new RegExp(`^Roots in the${EM}+Sleeps by day$`)));
    });
  });

  it('puts a line read in the wrong place where the page has it', () => {
    const rows = rowsOf('Old Tusk', 'Hits nine', 'Moves like the wind', 'Bites hard');
    const drafts = [0, 2, 3, 1].map((row, at): Draft => ({ kind: at === 0 ? 'name' : 'text', label: [], value: [...(rows[row]?.words ?? [])], heading: null }));
    expect(printedBy(drafts, rows, area(48, 62, 230, 74)).map((draft) => textOf(draft.value))).toEqual(['Old Tusk', 'Hits nine', 'Moves like the wind', 'Bites hard']);
  });

  it('parts a text it is cut from in two, over it and under it', () => {
    const rows = rowsOf('Old Tusk', 'Gores.', 'Runs at', 'the foe', 'and gores.');
    const [name = [], label = [], ...text] = rows.map((row) => row.words);
    const drafts: Draft[] = [{ kind: 'name', label: [], value: [...name], heading: null }, { kind: 'entry', label: [...label], value: text.flat(), heading: null }];
    expect(printedBy(drafts, rows, area(48, 90, 230, 102)).map((draft) => [draft.kind, textOf([...draft.label, ...draft.value])])).toEqual([['name', 'Old Tusk'], ['entry', 'Gores. Runs at'], ['text', 'the foe'], ['text', 'and gores.']]);
  });

  it('takes its words out of the cells of a table\u2019s line as well', () => {
    const rows = rowsOf('Old Tusk', 'Gore 5 12');
    const [name = [], [label, five, twelve] = []] = rows.map((row) => row.words);
    if (!label || !five || !twelve) throw new Error('The line is not cut as set.');
    const drafts: Draft[] = [{ kind: 'name', label: [], value: [...name], heading: null }, { kind: 'entry', label: [label], value: [five, twelve], heading: null, cells: [{ column: [], words: [five] }, { column: [], words: [twelve] }] }];
    const line = printedBy(drafts, rows, { page: 0, rects: [[twelve.x0, twelve.y0, twelve.x1, twelve.y1]] }).find((draft) => draft.kind === 'entry');
    expect(line?.cells?.map((cell) => textOf(cell.words))).toEqual(['5', '']);
  });

  it('has a line two parts of the frame share once', () => {
    const [rect] = [[48, 48, 230, 100] as const];
    const twice = framed({ page: 0, rect }, { page: 0, rect: [48, 88, 230, 136] });
    const read = readSchema(page, [twice, ...frames.slice(1)], noGlyphs, [asPrinted(area(48, 66, 230, 140))]);
    expect(said(read).filter((line) => line.startsWith('Speed'))).toEqual(['Speed 40 ft.']);
  });

  it('changes no other statblock, also where its lines told how to read them', () => {
    // The second beast's speed is doubted as longer than its siblings', which four statblocks are needed to tell.
    const four = lines.slice(0, 24).map((line, at): Set => (at === 9 ? { ...line, runs: [bold('Speed'), plain('20 ft. on sand and mud alike')] } : line));
    const [before, after] = [[], [asPrinted(area(48, 66, 230, 104))]].map((marks) => readSchema(printed(four), frames.slice(0, 4), noGlyphs, marks));
    expect(before?.blocks[1]?.items.find((item) => item.label === 'Speed')?.doubt).toBe('longer than its siblings');
    expect(after?.blocks[1]).toEqual(before?.blocks[1]);
  });

  it('has a word the book breaks at a line\u2019s end whole', () => {
    const broken = lines.map((line, at): Set => (at === 5 ? { ...line, runs: [plain('It bites the near-')] } : line));
    const below: Set = { x: 50, y: 136, runs: [plain('est foe first.')] };
    const own = printed([...broken, below]).map((line) => (line.text.endsWith('near-') ? { ...line, endHyphen: 'join' as const } : line));
    const taller = frames.map((frame, at) => (at === 0 ? framed({ page: 0, rect: [48, 48, 230, 150] }) : frame));
    expect(said(readSchema(own, taller, noGlyphs, [asPrinted(area(48, 120, 230, 150))])).slice(-2)).toEqual(['It bites the nearest', 'foe first.']);
  });
});

describe('a number under a picture', () => {
  /** A row of numbers with nothing but pictures over them, under each beast's name. */
  const { lines, frames } = beastPage(BEASTS);
  const set = lines.map((line, at): Set => (at % 6 === 1 ? { ...line, runs: [plain(`${10 + at}`), plain(`${at}`, { at: 100 } as object), plain('7', { at: 150 } as object)] } : line));

  it('takes the label the user types, in every statblock set alike by its place', () => {
    const read = readSchema(printed(set), frames, noGlyphs, [on(0, { kind: 'value', at: area(95, 60, 130, 80), label: 'Guard' })]);
    expect(read.blocks.map(({ items }) => items.find((item) => item.label === 'Guard')?.value)).toEqual(['1', '7', '13', '19', '25']);
  });

  it('is found by its row where the line over it was read otherwise', () => {
    // The third beast has its numbers two lines further down.
    const [row, speed] = [set[13], set[15]];
    const other = set.map((line, at): Set => ({ ...line, runs: (at === 13 ? speed : at === 15 ? row : line)?.runs ?? [] }));
    const read = readSchema(printed(other), frames, noGlyphs, [on(0, { kind: 'value', at: area(95, 60, 130, 80), label: 'Guard' })]);
    expect(read.blocks.map(({ items }) => items.find((item) => item.label === 'Guard')?.value)).toEqual(['1', '7', '13', '19', '25']);
  });

  it('is left alone in a statblock with fewer numbers there, where no place says which is which', () => {
    const fewer = set.map((line, at): Set => (at === 7 ? { ...line, runs: line.runs.slice(1) } : line));
    const read = readSchema(printed(fewer), frames, noGlyphs, [on(0, { kind: 'value', at: area(95, 60, 130, 80), label: 'Guard' })]);
    expect(read.blocks.map(({ items }) => items.some((item) => item.label === 'Guard'))).toEqual([true, false, true, true, true]);
  });
});
