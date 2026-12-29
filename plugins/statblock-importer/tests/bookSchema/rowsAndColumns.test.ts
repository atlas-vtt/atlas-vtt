import { describe, expect, it } from 'vitest';
import { readSchema } from '../../src/bookSchema/bookSchema';
import { bold, framed, noGlyphs, plain, printed, type Print, type Set } from './printedPage';

/** What one statblock reads as, set at the lines given under its name. */
function read(...body: readonly Set['runs'][]): string[] {
  const lines: Set[] = [{ x: 50, y: 50, runs: [bold('Marsh Hound', { size: 14 })] }, ...body.map((runs, row) => ({ x: (runs[0] as { at?: number }).at ?? 50, y: 70 + row * 13, runs }))];
  const { blocks } = readSchema(printed(lines), [framed({ page: 0, rect: [40, 48, 480, 80 + body.length * 13] })], noGlyphs);
  return (blocks[0]?.items ?? []).slice(1).map((item) => (item.label === null ? item.value : `${item.label}|${item.value}`));
}
const at = (x: number, print: Print): Set['runs'][number] => ({ ...print, at: x });
const cells = (texts: readonly string[], width = 60, set: (text: string) => Print = plain): Set['runs'] => texts.map((text, column) => at(50 + column * width, set(text)));

describe('rows of numbers', () => {
  it('under a row of scores are their modifiers', () => {
    expect(read(cells(['STR', 'DEX', 'CON', 'INT']), cells(['12', '10', '9', '14']), cells(['(+1)', '(+0)', '(-1)', '(+2)']), [bold('Speed'), plain('30')])).toEqual(['STR|12 (+1)', 'DEX|10 (+0)', 'CON|9 (-1)', 'INT|14 (+2)', 'Speed|30']);
  });

  it('are modifiers too where each score stands beside its name', () => {
    expect(read(cells(['STR 8', 'DEX 18', 'CON 10']), cells(['\u22121', '+4', '+0']), [bold('Speed'), plain('30')])).toEqual(['STR|8 \u22121', 'DEX|18 +4', 'CON|10 +0', 'Speed|30']);
  });

  it('say none with a dash', () => {
    expect(read(cells(['Climb 6', 'Lore -', 'Charm 2'], 90), cells(['Craft -', 'Aim 8', 'Force 4'], 90))).toEqual(['Climb|6', 'Lore|-', 'Charm|2', 'Craft|-', 'Aim|8', 'Force|4']);
  });
});

describe('two columns', () => {
  const pair = (left: string, right: string): Set['runs'] => [at(50, plain(left)), at(250, plain(right))];

  it('of pairs side by side are read along their lines, under the heading over both', () => {
    expect(read(pair('Style: 3', 'Health: 5'), [at(50, bold('Primary', { color: 0xffffff }))], pair('Body: 2', 'Charm: 3'), pair('Force: 1', 'Will: 4'), [at(50, bold('Secondary', { color: 0xffffff }))], pair('Size: 0', 'Speed: 9'), pair('Move: 4', 'Guard: 6')))
      .toEqual(['Style|3', 'Health|5', 'Primary', 'Body|2', 'Charm|3', 'Force|1', 'Will|4', 'Secondary', 'Size|0', 'Speed|9', 'Move|4', 'Guard|6']);
  });

  it('do not begin in a row of numbers above them', () => {
    const numbers = [50, 110, 170, 230, 290, 350].map((x, index) => at(x, plain(`${20 + index}`)));
    const rows = [['Weapons', 'Armour'], ['Axe (WB+1)', 'Metal helm (PA+1)'], ['Salve', 'Leather greaves (PA+1)'], ['Dagger', 'Round shield (PA+1)']].map(([left = '', right = '']) => [at(80, plain(left)), at(250, plain(right))]);
    const lines = read([plain('Seen in the hills by night, and by day in the deep woods.')], numbers, ...rows).join(' ');
    expect(lines).toContain('20 21 22 23 24 25');
    expect(lines.indexOf('Dagger')).toBeLessThan(lines.indexOf('Armour'));
  });
});

describe('icons and marks', () => {
  const icon = (text: string): Print => ({ text, size: 10, bold: true });

  it('of a private code are no words, and make no column of their own', () => {
    expect(read([at(50, icon('\uf004')), at(75, plain('AC: 13'))], [at(50, icon('\uf005')), at(75, plain('HP: 9'))], [at(50, icon('\uf006')), at(75, plain('Speed: 30'))])).toEqual(['AC|13', 'HP|9', 'Speed|30']);
  });
});

describe('a table whose lines are statblocks', () => {
  it('says how many there are under the head of the names', () => {
    const lines: Set[] = [{ x: 50, y: 50, runs: cells(['Model', 'Hits', 'Nerve', 'Shoot']) }, ...['1 Chief', '0-1 Riders'].map((name, row) => ({ x: 50, y: 65 + row * 15, runs: cells([name, '5', '2+', '-1']) }))];
    const { blocks } = readSchema(printed(lines), [0, 1].map((row) => framed({ page: 0, rect: [48, 48, 350, 62] }, { page: 0, rect: [48, 63 + row * 15, 350, 77 + row * 15] })), noGlyphs);
    expect(blocks[1]?.items.map((item) => `${item.label ?? ''}|${item.value}`)).toEqual(['|Riders', 'Model|0-1', 'Hits|5', 'Nerve|2+', 'Shoot|-1']);
  });
});
