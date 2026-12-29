import { describe, expect, it } from 'vitest';
import { readSchema, type SchemaRead } from '../../src/bookSchema/bookSchema';
import type { FrameCorrection, PrintedPlace, SchemaCorrection } from '../../src/bookSchema/schemaTypes';
import { BEASTS, beastPage, bold, framed, noGlyphs, plain, printed, type Set } from './printedPage';

/** The place of a text on the page: letters are half as wide as high. */
function placeOf(lines: readonly Set[], line: number, text: string): PrintedPlace {
  const own = printed(lines)[line];
  const said = own?.spans.map((span) => span.text).join('') ?? '';
  const from = said.indexOf(text);
  if (!own || from < 0) throw new Error(`"${text}" is not in "${said}"`);
  let at = 0;
  const rects = own.spans.flatMap((span): PrintedPlace['rects'] => {
    const [start, end] = [Math.max(from, at), Math.min(from + text.length, at + span.text.length)];
    const left = span.bbox[0] + (start - at) * (span.size / 2);
    at += span.text.length;
    return end > start ? [[left, span.bbox[1], left + (end - start) * (span.size / 2), span.bbox[3]]] : [];
  });
  return { page: own.page, rects };
}

const said = (read: SchemaRead): string[][] => read.blocks.map(({ items }) => items.map((item) => `${item.label ?? ''}|${item.value}`));
const on = (frame: number, correction: SchemaCorrection): FrameCorrection => ({ frame, correction });

describe('a correction on the page', () => {
  const { lines, frames } = beastPage(BEASTS);
  /** Lines of the nth statblock on the page. */
  const LINES = 6;

  it('changes nothing where there is none', () => {
    expect(readSchema(printed(lines), frames, noGlyphs, []).changed).toEqual([]);
  });

  describe('of a value the reading left in a line', () => {
    const page = lines.map((line, at) => (at % LINES === 1 ? { ...line, runs: [bold('Armour'), plain(`${10 + at} natural cover of the hills`)] } : line));
    const at = placeOf(page, 1, 'cover of the hills');

    it('gives it its label there and in every statblock set alike, each from its own print', () => {
      const own = page.map((line, index) => (index === 13 ? { ...line, runs: [bold('Armour'), plain('23 natural')] } : line));
      const read = readSchema(printed(own), frames, noGlyphs, [on(0, { kind: 'value', at, label: placeOf(own, 1, 'Armour') })]);
      expect(said(read)[0]).toContain('Armour|cover of the hills');
      expect(read.changed[0]).toContain(0);
    });
  });

  it('takes the name the user points at, and the line set alike in the others', () => {
    // The largest line is a chapter mark; the names stand under it.
    const page = lines.flatMap((line, at): Set[] => (at % LINES === 0 ? [{ ...line, runs: [bold(`Plate ${'ABCDE'[at / LINES] ?? ''}`, { size: 14 })] }, { x: 50, y: line.y + 9, runs: [plain(BEASTS[at / LINES]?.name ?? '', { size: 9, italic: true, color: 0x0000ff })] }] : [line]));
    const correction: SchemaCorrection = { kind: 'name', at: placeOf(page, 1, 'Marsh Hound') };
    const read = readSchema(printed(page), frames, noGlyphs, [on(0, correction)]);
    expect(read.blocks.map((block) => block.items.find((item) => item.kind === 'name')?.value)).toEqual(BEASTS.map((beast) => beast.name));
    expect(read.changed).toEqual([[0, 1, 2, 3, 4]]);
  });

  it('joins a line cut off in every statblock that shows the same cut', () => {
    const height = 130;
    const cut = lines.flatMap((line, at): Set[] => (at % LINES === 5 ? [line, { x: 50, y: line.y + 14, runs: [bold('Effect'), plain('the prey is held.')] }] : [line]));
    const taller = frames.map((_, at) => framed({ page: 0, rect: [48, 48 + at * height, 230, 152 + at * height] }));
    const before = readSchema(printed(cut), taller, noGlyphs);
    expect(said(before)[0]).toContain('Effect|the prey is held.');
    const read = readSchema(printed(cut), taller, noGlyphs, [on(2, { kind: 'joined', at: placeOf(cut, 2 * (LINES + 1) + 6, 'Effect') })]);
    expect(said(read).map((own) => own.at(-1))).toEqual(BEASTS.map((beast) => `Bite|${beast.bite} Effect the prey is held.`));
    expect(read.changed).toEqual([[0, 1, 2, 3, 4]]);
  });

  it('makes a role of what was pointed at, right for one and right for the book', () => {
    const read = readSchema(printed(lines), frames, noGlyphs, [on(1, { kind: 'role', role: 'initiative', at: placeOf(lines, LINES + 3, '20') })]);
    expect(read.tokens.map((own) => own.initiative?.value)).toEqual(['40', '20', '30', '50', '40']);
    expect(read.blocks).toEqual(readSchema(printed(lines), frames, noGlyphs).blocks);
  });

  it('takes the number pointed at out of a line that opens with another', () => {
    const page = lines.map((line, at) => (at % LINES === 3 ? { ...line, runs: [plain(`${at} 88 189 P1`)] } : line));
    const read = readSchema(printed(page), frames, noGlyphs, [on(0, { kind: 'role', role: 'hit-points', at: placeOf(page, 3, '189') })]);
    expect(read.tokens[0]?.['hit-points']).toMatchObject({ value: '189', doubt: null });
  });

  it('gives a role nowhere once the user said the book prints none', () => {
    const read = readSchema(printed(lines), frames, noGlyphs, [on(0, { kind: 'role', role: 'armour', at: null })]);
    expect(read.tokens.every((own) => own.armour === undefined)).toBe(true);
  });

  it('keeps a typed value to its own statblock', () => {
    const plainly = readSchema(printed(lines), frames, noGlyphs);
    const read = readSchema(printed(lines), frames, noGlyphs, [on(3, { kind: 'typed', property: 'label:speed', text: '60 ft.' })]);
    expect(said(read)[3]).toContain('Speed|60 ft.');
    expect(said(read).filter((_, at) => at !== 3)).toEqual(said(plainly).filter((_, at) => at !== 3));
  });

  it('is never overruled by one made on another statblock, and speaks for itself alone where it differs from one carried there', () => {
    const page = lines.map((line, at) => (at % LINES === 1 ? { ...line, runs: [bold('Armour'), plain('12 * thick'), plain('hide', { italic: true })] } : line));
    const label = (frame: number): PrintedPlace => placeOf(page, frame * LINES + 1, 'Armour');
    const corrections = [on(0, { kind: 'value', at: placeOf(page, 1, '12'), label: label(0) }), on(1, { kind: 'value', at: placeOf(page, LINES + 1, '12 * thick'), label: label(1) })];
    const armour = (given: readonly FrameCorrection[]): (string | undefined)[] => said(readSchema(printed(page), frames, noGlyphs, given)).slice(0, 3).map((own) => own[1]);
    expect(armour(corrections)).toEqual(['Armour|12', 'Armour|12 * thick', 'Armour|12']);
    expect(armour([...corrections].reverse())).toEqual(['Armour|12', 'Armour|12 * thick', 'Armour|12 * thick']);
  });
});
