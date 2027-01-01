import { describe, expect, it } from 'vitest';
import { parseTemplate } from '../../src/atlasModel/statblocks/format/parseTemplate';
import { readSchema } from '../../src/bookSchema/bookSchema';
import { bookTemplates, type BookTemplates } from '../../src/bookSchema/bookTemplates';
import type { KeptKeys } from '../../src/bookSchema/templateKeys';
import { BEASTS, beastPage, bold, framed, noGlyphs, plain, printed, type Set } from './printedPage';

const half = (): number => 0.5;
const made = (lines: readonly Set[], frames: Parameters<typeof readSchema>[1], kept: KeptKeys = {}): BookTemplates => bookTemplates('Book', readSchema(printed(lines), frames, noGlyphs).blocks, kept, half);
const { lines, frames } = beastPage(BEASTS);

/** Five statblocks of a name and labelled lines under each other. */
function listed(rows: readonly (readonly (readonly [label: string, value: string])[])[]): { lines: Set[]; frames: ReturnType<typeof framed>[] } {
  const height = 20 + 14 * Math.max(...rows.map((own) => own.length));
  return {
    lines: rows.flatMap((own, at) => [{ x: 50, y: 50 + at * height, runs: [bold(BEASTS[at]?.name ?? '', { size: 14 })] }, ...own.map(([label, value], row) => ({ x: 50, y: 68 + at * height + row * 12, runs: [bold(label), plain(value)] }))]),
    frames: rows.map((own, at) => framed({ page: 0, rect: [48, 48 + at * height, 300, 70 + at * height + own.length * 12] })),
  };
}

describe('the template of a book', () => {
  it('has the labels the book prints, in its order, and is a valid template', () => {
    const { templates } = made(lines, frames);
    expect(templates).toHaveLength(1);
    expect(templates[0]?.fields.map((field) => [field.key, field.label])).toEqual([['name', 'Name'], ['image', 'Portrait'], ['ac', 'Armour'], ['hp', 'Hit Points'], ['speed', 'Speed'], ['actions', 'ACTIONS']]);
    expect(parseTemplate(JSON.parse(JSON.stringify(templates[0]))).status).toBe('ok');
  });

  it('writes the same whatever order the statblocks are read in', () => {
    const forth = made(lines, frames);
    const back = made(lines, [...frames].reverse());
    expect([...back.statblocks].reverse().map((each) => each.fields)).toEqual(forth.statblocks.map((each) => each.fields));
    expect(back.templates).toEqual(forth.templates);
  });

  it('keeps the keys the notes use when it is read again', () => {
    const kept = { 'label:speed': 'pace' };
    expect(made(lines, frames, kept).statblocks[0]?.fields).toMatchObject({ pace: '40 ft.' });
    expect(made(lines, frames, kept).keys['label:speed']).toBe('pace');
  });

  it('keeps a plus, a minus and the dice', () => {
    const { lines: page, frames: own } = listed(BEASTS.map((_, at) => [['Attack', at === 0 ? '+8' : '+4'], ['Morale', at === 0 ? '\u22121' : '2'], ['Damage', '1d6\u22121']]));
    expect(made(page, own).statblocks[0]?.fields).toMatchObject({ attack: '+8', morale: '\u22121', damage: '1d6\u22121' });
  });

  it('keeps labels a single statblock has in one list where they stand, instead of a field for each', () => {
    const { lines: page, frames: own } = listed(BEASTS.map((_, at) => [['Armour', '12'], ['Speed', '30'], ...(at === 2 ? [['Curse', 'cold hands'], ['Treasure', 'a ring']] as const : [])]));
    const { templates, statblocks } = made(page, own);
    expect(templates[0]?.fields.map((field) => field.key)).toEqual(['name', 'image', 'ac', 'speed', 'after_speed']);
    expect(statblocks[2]?.fields.after_speed).toEqual([{ name: 'Curse', desc: 'cold hands' }, { name: 'Treasure', desc: 'a ring' }]);
  });

  it('goes by one key for a label one statblock misspells', () => {
    const { lines: page, frames: own } = listed(BEASTS.map((_, at) => [['Armour', '12'], [at === 1 ? 'Desciption' : 'Description', 'a beast of the hills']]));
    expect(made(page, own).statblocks[1]?.fields.description).toBe('a beast of the hills');
  });

  it('makes one table of a printed table of scores, with the numbers beside them as its column', () => {
    const labels = ['STR', 'DEX', 'CON', 'INT'];
    const page = BEASTS.flatMap((beast, at): Set[] => [
      { x: 50, y: 50 + at * 100, runs: [bold(beast.name, { size: 14 })] },
      { x: 50, y: 70 + at * 100, runs: labels.map((label, column) => ({ ...bold(label), at: 50 + column * 60 })) },
      { x: 50, y: 82 + at * 100, runs: labels.map((_, column) => ({ ...plain(`${10 + 2 * column + at} (+${column})`), at: 50 + column * 60 })) },
    ]);
    const { templates, statblocks } = made(page, BEASTS.map((_, at) => framed({ page: 0, rect: [48, 48 + at * 100, 300, 94 + at * 100] })));
    const [template] = templates;
    expect(template?.fields.find((field) => field.type === 'scores')).toMatchObject({ key: 'str_to_int', slots: labels });
    expect(statblocks[1]?.fields).toMatchObject({ str_to_int: [11, 13, 15, 17], str_to_int_2: { str: 0, dex: 1, con: 2, int: 3 } });
    expect(template?.layout.blocks.find((block) => block.type === 'scores')).toMatchObject({ columns: [{ field: 'str_to_int_2', display: 'signed' }] });
  });

  it('says where each value was read', () => {
    expect(made(lines, frames).statblocks[0]?.places.hp).toEqual([{ page: 0, rects: [[50, 80, 140, 90]] }]);
  });

  it('gives each kind of statblock its own template', () => {
    const beasts = listed(BEASTS.map(() => [['Armour', '12'], ['Speed', '30'], ['Morale', '7']]));
    const carts = listed(BEASTS.map(() => [['Seats', '4'], ['Hull', '40'], ['Fuel', '9']]));
    const second = carts.lines.map((line) => ({ ...line, page: 1 }));
    const all = [...beasts.frames, ...carts.frames.map(({ parts }) => framed(...parts.map((part) => ({ ...part, page: 1 }))))];
    const { templates, statblocks } = made([...beasts.lines, ...second], all);
    expect(templates.map((template) => template.fields.length)).toEqual([5, 5]);
    expect(statblocks.map((each) => each.template)).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
  });
});
