import { describe, expect, it } from 'vitest';
import type { TemplateBlock } from '../../src/atlasModel/statblocks/model/templateTypes';
import { readSchema } from '../../src/bookSchema/bookSchema';
import { bookTemplates } from '../../src/bookSchema/bookTemplates';
import { bold, framed, noGlyphs, plain, printed, type Print, type Set } from './printedPage';

const at = (x: number, print: Print): Set['runs'][number] => ({ ...print, at: x });
type Body = readonly (readonly [y: number, ...runs: Set['runs']])[];

const HEIGHT = 200;

/** Statblocks under each other on one page, each a name and the lines at the heights given under it. */
function readAll(...bodies: readonly { readonly name: Set['runs']; readonly body: Body }[]): string[][] {
  const lines = bodies.flatMap(({ name, body }, index): Set[] => {
    const top = 50 + index * HEIGHT;
    return [{ x: 50, y: top, runs: name }, ...body.map(([y, ...runs]) => ({ x: (runs[0] as { at?: number }).at ?? 50, y: top + 20 + y, runs }))];
  });
  const frames = bodies.map(({ body }, index) => framed({ page: 0, rect: [40, 48 + index * HEIGHT, 560, 90 + index * HEIGHT + Math.max(...body.map(([y]) => y))] }));
  return readSchema(printed(lines), frames, noGlyphs).blocks.map((block) => block.items.map((item) => (item.label === null ? item.value : `${item.label}|${item.value}`)));
}
const one = (name: Set['runs'], ...body: Body): string[] => readAll({ name, body })[0] ?? [];
const head = (text: string): Set['runs'] => [bold(text, { size: 14 })];

describe('the name', () => {
  it('ends before a bracket that holds a sentence', () => {
    expect(one([bold('Marsh Imps', { size: 14 }), plain('(These small devils of the fen have a bite that burns')], [0, plain('for days, and no fear of fire).')])[0]).toBe('Marsh Imps');
  });

  it('stands behind the word that says it is one', () => {
    expect(one([bold('Codename:', { size: 14 }), plain('Magpie', { size: 14 })], [0, bold('Speed:'), plain('6')])[0]).toBe('Magpie');
  });
});

describe('a list under a head', () => {
  const row = (y: number, ...texts: readonly string[]): readonly [number, ...Set['runs']] => [y, ...texts.map((text, column) => at(50 + column * 60, plain(text)))];

  it('has a line for each number in its first column, which goes by the name over it', () => {
    const read = one(head('Marsh Hound'), row(0, 'Rank', 'STR', 'DEX', 'CON'), row(14, '1/8', '+1', '+2', '+1'), row(28, '1/4', '+2', '+2', '+1'), row(42, '1/2', '+3', '+2', '+1'));
    expect(read.slice(2)).toEqual(['Rank 1/8|+1 +2 +1', 'Rank 1/4|+2 +2 +1', 'Rank 1/2|+3 +2 +1']);
  });

  it('is no head because it comes back: numbers name nothing', () => {
    const body = (last: string): Body => [row(0, 'Weapon', 'Roll', 'Damage'), row(14, 'Fist', '+4', '1d3+2'), row(28, 'Spear', '+4', last)];
    const [first] = readAll({ name: head('Marsh Hound'), body: body('1d6+2') }, { name: head('Cave Crab'), body: body('1d8+2') });
    expect(first?.slice(2)).toEqual(['Fist|+4 1d3+2', 'Spear|+4 1d6+2']);
  });
});

describe('run-in labels in one paragraph', () => {
  it('are told by their look, whatever commas stand between and inside the values', () => {
    const body = (hits: string, bite: string): Body => [[0, bold('AC'), plain('4 [15],'), bold('HD'), plain(`${hits},`), bold('Att'), plain('1 x')], [12, plain(`${bite}, 1 x gaze (ice),`), bold('MV'), plain('60,'), bold('AL'), plain('Neutral')]];
    const [first] = readAll({ name: head('Marsh Hound'), body: body('6 (28 hp)', 'bite (1d10)') }, { name: head('Cave Crab'), body: body('5 (20 hp)', 'claw (1d6)') }, { name: head('Grey Stag'), body: body('3 (14 hp)', 'horn (1d8)') });
    expect(first?.slice(1)).toEqual(['AC|4 [15]', 'HD|6 (28 hp)', 'Att|1 x bite (1d10), 1 x gaze (ice)', 'MV|60', 'AL|Neutral']);
  });
});

describe('the sheet of values with notes', () => {
  it('has a text field where one statblock adds a note to its number', () => {
    const body = (score: string): Body => [[0, bold('Guard:'), plain(score)], [14, bold('Speed:'), plain('6')]];
    const lines = ['3', '2 (Seen)', '4'].map((score, index) => ({ name: head(['Marsh Hound', 'Cave Crab', 'Grey Stag'][index] ?? ''), body: body(score) }));
    const all = lines.flatMap(({ name, body: own }, index): Set[] => [{ x: 50, y: 50 + index * HEIGHT, runs: name }, ...own.map(([y, ...runs]) => ({ x: 50, y: 70 + index * HEIGHT + y, runs }))]);
    const { blocks, tokens } = readSchema(printed(all), lines.map((_, index) => framed({ page: 0, rect: [40, 48 + index * HEIGHT, 300, 100 + index * HEIGHT] })), noGlyphs);
    const { templates } = bookTemplates('Book', blocks, {}, () => 0.5, tokens);
    expect(templates[0]?.fields.find((field) => field.label === 'Guard')?.type).toBe('text');
    expect(templates[0]?.layout.blocks.filter((block: TemplateBlock) => block.type === 'pairs')).toEqual([]);
  });
});
