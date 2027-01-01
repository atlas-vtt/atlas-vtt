import { describe, expect, it } from 'vitest';
import { readSchema } from '../../src/bookSchema/bookSchema';
import { BEASTS, bold, framed, noGlyphs, plain, printed, type Set } from './printedPage';

type Frames = Parameters<typeof readSchema>[1];
const items = (lines: readonly Set[], frames: Frames): string[][] => readSchema(printed(lines), frames, noGlyphs).blocks.map((block) => block.items.filter((item) => item.property !== 'heading' && !item.property.startsWith('columns:')).map((item) => `${item.label ?? ''}|${item.value}`));

const HEIGHT = 120;
/** Statblocks under each other: a name, then the lines `body` gives for each. */
function page(body: (at: number) => readonly Set['runs'][], names = BEASTS.map((beast) => beast.name)): { lines: Set[]; frames: Frames } {
  return {
    lines: names.flatMap((name, at) => [{ x: 50, y: 50 + at * HEIGHT, runs: [bold(name, { size: 14 })] }, ...body(at).map((runs, row) => ({ x: runs[0] && 'at' in runs[0] ? runs[0].at ?? 50 : 50, y: 70 + at * HEIGHT + row * 13, runs }))]),
    frames: names.map((_, at) => framed({ page: 0, rect: [48, 48 + at * HEIGHT, 420, 48 + (at + 1) * HEIGHT - 12] })),
  };
}
const first = (body: (at: number) => readonly Set['runs'][]): string[] | undefined => {
  const { lines, frames } = page(body);
  return items(lines, frames)[0];
};
const alone = (body: readonly Set['runs'][]): string[] | undefined => {
  const { lines, frames } = page(() => body, ['Marsh Hound']);
  return items(lines, frames)[0];
};

describe('what tells a label from its value', () => {
  it('a colon, however many stand on a line and whatever parts them', () => {
    expect(first((at) => [[plain(`AC: ${13 + at} | DR: +4 | Initiative: +3`)], [plain('HP: 10, Mana: 4')], [plain('Loot: BW: 2')]])).toEqual(['|Marsh Hound', 'AC|13', 'DR|+4', 'Initiative|+3', 'HP|10', 'Mana|4', 'Loot|BW: 2']);
  });

  it('a string of values whose words come back in the other statblocks, over its line breaks', () => {
    const { lines, frames } = page((at) => [[plain(`Niv ${at + 1}; Inic 1${at}; Mov 15; Atq`)], [plain(`${['bite', 'claws', 'sting', 'horns', 'tusks'][at] ?? ''} (1d6); Def ${11 + at}`)]]);
    const read = items(lines, frames);
    expect(read[1]).toEqual(['|Cave Crab', 'Niv|2', 'Inic|11', 'Mov|15', 'Atq|claws (1d6)', 'Def|12']);
  });

  it('stops before commas, where stops part the values', () => {
    expect(first((at) => [[plain(`AC 1${at}. Saves Int +6, Wis +3. HP 4${at}. Speed 30 ft.`)]])).toEqual(['|Marsh Hound', 'AC|10.', 'Saves Int|+6, Wis +3.', 'HP|40.', 'Speed|30 ft.']);
  });

  it('a column of names beside a column of values, with no other statblock to confirm it', () => {
    const at = (x: number, text: string): Set['runs'][number] => ({ ...plain(text), at: x });
    expect(alone([[at(50, 'Gear'), at(150, 'a pick, a crude lamp and')], [at(150, 'a sack')], [at(50, 'Gifts'), at(150, 'born miner of the hills')], [at(50, 'Loot'), at(150, '1d6 florins each')]]))
      .toEqual(['|Marsh Hound', 'Gear|a pick, a crude lamp and a sack', 'Gifts|born miner of the hills', 'Loot|1d6 florins each']);
  });

  it('print of its own, with no other statblock to confirm it', () => {
    expect(alone([[bold('Hit Points'), plain('9 (2d8)')], [bold('Speed'), plain('40 ft.')]])).toEqual(['|Marsh Hound', 'Hit Points|9 (2d8)', 'Speed|40 ft.']);
  });
});

describe('tables', () => {
  const COLUMNS = [50, 110, 170, 230, 290];
  const row = (cells: readonly string[]): Set['runs'] => cells.map((text, at) => ({ ...plain(text), at: COLUMNS[at] ?? 0 }));

  it('stand under a head that comes back in the others, whatever its names and values look like', () => {
    expect(first((at) => [row(['Avg', 'Avg', '100%', '75%', 'Type']), row(['Hit', 'Hurt', 'Roll', 'Roll', 'Kind']), row([`${7 + at}`, `+${at}`, 'NA', `L${at}`, ['a', 'b', 'c', 'd', 'e'][at] ?? ''])]))
      .toEqual(['|Marsh Hound', 'Avg Hit|7', 'Avg Hurt|+0', '100% Roll|NA', '75% Roll|L0', 'Type Kind|a']);
  });

  it('make a statblock of each line, where the lines share their head', () => {
    const lines: Set[] = [{ x: 50, y: 50, runs: row(['Model', 'Hits', 'Nerve', 'Shoot', 'Rep']) }, ...BEASTS.map((beast, at) => ({ x: 50, y: 65 + at * 15, runs: row([beast.name.split(' ')[1] ?? '', `${at + 3}`, `${at + 2}+`, '-1', `${6 - at}`]) }))];
    const head = { page: 0, rect: [48, 48, 350, 62] as const };
    const frames = BEASTS.map((_, at) => framed(head, { page: 0, rect: [48, 63 + at * 15, 350, 77 + at * 15] }));
    expect(items(lines, frames)[2]).toEqual(['|Viper', 'Model|', 'Hits|5', 'Nerve|4+', 'Shoot|-1', 'Rep|4']);
  });

  it('make a statblock of each column, where the columns share the names of their lines', () => {
    const labels = ['Soldier', 'Tech', 'Pilot', 'Grit'];
    const lines: Set[] = [{ x: 120, y: 50, runs: BEASTS.slice(0, 3).map((beast, at) => ({ ...plain(beast.name.split(' ')[0] ?? ''), at: 120 + at * 60 })) }, ...labels.map((label, at) => ({ x: 50, y: 65 + at * 15, runs: [{ ...plain(label), at: 50 }, ...[0, 1, 2].map((column) => ({ ...plain(`${at + 2 * column}`), at: 130 + column * 60 }))] }))];
    const names = { page: 0, rect: [48, 48, 100, 125] as const };
    expect(items(lines, [0, 1, 2].map((at) => framed(names, { page: 0, rect: [115 + at * 60, 48, 172 + at * 60, 125] })))[1]).toEqual(['|Cave', 'Soldier|2', 'Tech|3', 'Pilot|4', 'Grit|5']);
  });

  it('give the badges of a card the labels under them', () => {
    expect(first((at) => [[plain(`${26 + at}`)], [plain('CA')], [plain(`${190 + at}`)], [plain('PV')]])).toEqual(['|Marsh Hound', 'CA|26', 'PV|190']);
  });
});

describe('names', () => {
  it('end where the statblock runs on behind a colon, their bracket closed first', () => {
    const lines: Set[] = [
      { x: 50, y: 50, runs: [bold('Small Beast (Bird, Cat,')] }, { x: 50, y: 62, runs: [bold('Dog):'), plain('Bite d4. HP 4.')] },
      { x: 50, y: 100, runs: [bold('Tough Beast:'), plain('Bite d6. HP 9.')] }, { x: 50, y: 150, runs: [bold('Old Beast:'), plain('Bite d8. HP 12.')] },
    ];
    const read = items(lines, [50, 100, 150].map((y) => framed({ page: 0, rect: [48, y - 2, 250, y + 24] })));
    expect(read[0]).toEqual(['|Small Beast (Bird, Cat, Dog)', 'Bite|d4.', 'HP|4.']);
    expect(read[1]).toEqual(['|Tough Beast', 'Bite|d6.', 'HP|9.']);
  });

  it('may come twice in a book', () => {
    const { lines, frames } = page(() => [[bold('Hit Points'), plain('9')]], ['Hound', 'Hound', 'Viper']);
    expect(items(lines, frames).map((own) => own[0])).toEqual(['|Hound', '|Hound', '|Viper']);
  });
});

describe('what cannot be read for sure', () => {
  const doubts = (value: string, name = 'Marsh Hound'): (string | null)[] => {
    const { lines, frames } = page((at) => [[bold('Armour'), plain(at === 0 ? value : '12')]], [name, 'Cave Crab', 'Reed Viper']);
    return (readSchema(printed(lines), frames, noGlyphs).blocks[0]?.items ?? []).map((item) => item.doubt);
  };

  it.each([['an open bracket', '16 (with a shield'], ['a sign without a letter', '16 \ufffd'], ['letters run together', '16 HEADplate']])('is doubted: %s', (_, value) => {
    expect(doubts(value).at(-1)).not.toBeNull();
  });

  it('is doubted: a name that is a piece of a sentence', () => {
    expect(doubts('12', 'for they know it is his gift')[0]).not.toBeNull();
    expect(doubts('12')).toEqual([null, null]);
  });

  it('comes out empty for frames that hold nothing', () => {
    expect(readSchema([], [framed({ page: 3, rect: [0, 0, 10, 10] }), framed()], noGlyphs)).toMatchObject({ blocks: [{ items: [] }, { items: [] }], tokens: [{}, {}], changed: [] });
  });
});
