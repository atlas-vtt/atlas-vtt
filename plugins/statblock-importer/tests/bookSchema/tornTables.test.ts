import { describe, expect, it } from 'vitest';
import { readSchema } from '../../src/bookSchema/bookSchema';
import { bold, framed, noGlyphs, plain, printed, type Print, type Set } from './printedPage';

const at = (x: number, print: Print): Set['runs'][number] => ({ ...print, at: x });

/** What a statblock reads as whose lines stand at the heights given, under its name. */
function read(...body: readonly (readonly [y: number, ...runs: Set['runs']])[]): string[] {
  const lines: Set[] = [{ x: 50, y: 50, runs: [bold('Marsh Hound', { size: 14 })] }, ...body.map(([y, ...runs]) => ({ x: (runs[0] as { at?: number }).at ?? 50, y: 70 + y, runs }))];
  const { blocks } = readSchema(printed(lines), [framed({ page: 0, rect: [40, 48, 560, 90 + Math.max(...body.map(([y]) => y))] })], noGlyphs);
  return (blocks[0]?.items ?? []).slice(1).map((item) => (item.label === null ? item.value : `${item.label}|${item.value}`));
}

describe('a column of nothing but numbers', () => {
  it('is read with the names on its right, and takes what stands in brackets behind them', () => {
    const rows = [['-2', 'Aim'], ['3', 'Brawn (Might, Climb)'], ['0', 'Craft'], ['1', 'Will (Courage)']];
    expect(read(...rows.map(([score = '', name = ''], row) => [row * 14, at(60, plain(score)), at(160, bold(name))] as const))).toEqual(['Aim|-2', 'Brawn|3 (Might, Climb)', 'Craft|0', 'Will|1 (Courage)']);
  });

  it('stands between two columns of names: each pair is read whole, down the longer way', () => {
    const rows = [['Brawn', '2', 'Aim', '3'], ['Bone', '3', 'Wit', '4'], ['Speed', '2', 'Sense', '5'], ['Craft', '3', 'Charm', '5']];
    expect(read(...rows.map((cells, row) => [row * 14, ...cells.map((text, column) => at(60 + column * 80, plain(text)))] as const))).toEqual(['Brawn|2', 'Bone|3', 'Speed|2', 'Craft|3', 'Aim|3', 'Wit|4', 'Sense|5', 'Charm|5']);
  });

  it('belongs to a name set on two lines beside it', () => {
    expect(read(
      [0, at(60, plain('Flames of'))], [6, at(160, plain('+7')), at(220, plain('Cone, damage 8'))], [12, at(60, plain('the deep'))],
      [30, at(60, plain('Bite'))], [30, at(160, plain('+9')), at(220, plain('Close, damage 6'))],
      [46, at(60, plain('Kick'))], [46, at(160, plain('+8')), at(220, plain('Close, damage 2'))],
    )).toEqual(['Flames of the deep|+7 Cone, damage 8', 'Bite|+9 Close, damage 6', 'Kick|+8 Close, damage 2']);
  });
});

describe('two columns', () => {
  it('stop at a large line over both, and go on under it', () => {
    const list = (y: number, left: string, right: string): readonly [number, ...Set['runs']] => [y, at(50, plain(left)), at(250, plain(right))];
    const head = (y: number, text: string): readonly [number, ...Set['runs']] => [y, at(50, bold(text, { size: 14 }))];
    expect(read(head(0, 'TRICKS'), list(20, 'Lucky', 'Quick feet'), list(34, 'Loyal', 'Deep sleeper'), list(48, 'Tireless', 'Watchful'), head(68, 'GEAR'), list(88, 'Collar', 'Old bone'), list(102, 'Brass bell', 'Blanket'), list(116, 'Long leash', 'Bowl')).join(' '))
      .toMatch(/TRICKS.*Lucky.*Watchful GEAR Collar.*Bowl/);
  });

  it('are none in one line of two values', () => {
    expect(read([0, at(50, bold('Effort:')), at(100, plain('10')), at(250, bold('Guard:')), at(300, plain('0'))], [14, bold('Attacks:')], [28, plain('Bite and hold on until the prey gives up.')]).slice(0, 2)).toEqual(['Effort|10', 'Guard|0']);
  });
});

describe('a table whose cells take several lines', () => {
  it('is read column by column where each line says the same of all columns', () => {
    const lines = [['Bite', 'Howl', 'Pounce'], ['2d6', '1d10', '3d8'], ['5 feet', '60 feet', '20 feet'], ['70%', '65%', '80%'], ['1 round', '3 rounds', '1 round']];
    expect(read(...lines.map((cells, row) => [row * 13, ...cells.map((text, column) => at(60 + column * 110, plain(text)))] as const))).toEqual(['Bite|2d6 5 feet 70% 1 round', 'Howl|1d10 60 feet 65% 3 rounds', 'Pounce|3d8 20 feet 80% 1 round']);
  });

  it('gives each name of a long head the value under it, with what wraps in its cell', () => {
    const names = ['Rank', 'EF', 'EH', 'Guard', 'L', 'M', 'P', '100%', '50%', 'Moral', 'Pace'];
    const values = ['7', '22', '49', 'L4', '10', '9', '8', '26', '14', '11'];
    const row = (texts: readonly string[], y: number): readonly [number, ...Set['runs']] => [y, ...texts.map((text, column) => at(50 + column * 45, plain(text)))];
    expect(read(row(names, 0), [12, at(500, plain('20'))], [22, at(488, plain('(running)'))], row(values, 26), [30, at(500, plain('70'))])).toEqual([...values.map((value, column) => `${names[column] ?? ''}|${value}`), 'Pace|20 (running) 70']);
  });
});

describe('what a line and the next say', () => {
  it('is one text inside a bracket, whatever names stand in it', () => {
    expect(read([0, at(50, bold('Change.')), at(90, plain('Another shape (Climb 4, Swim 3, Guard 4,'))], [12, at(50, plain('Leap 6, Hide 6), then back at dawn'))], [24, at(50, bold('Leap.')), at(80, plain('Far and high over any wall there is.'))]))
      .toEqual(['Change|Another shape (Climb 4, Swim 3, Guard 4, Leap 6, Hide 6), then back at dawn', 'Leap|Far and high over any wall there is.']);
  });

  it('ends with the value where a sentence begins under it', () => {
    expect(read([0, at(50, bold('Cost:')), at(80, plain('4'))], [11, at(50, plain('You draw the warmth out of all that stand near.'))])).toEqual(['Cost|4', 'You draw the warmth out of all that stand near.']);
  });

  it('is one value where it is set in under it', () => {
    expect(read([0, at(50, bold('Drive:')), at(120, plain('Main drive 4,'))], [12, at(120, plain('Jump (long)'))], [26, at(50, bold('Hull:')), at(120, plain('Light'))])).toEqual(['Drive|Main drive 4, Jump (long)', 'Hull|Light']);
  });

  it('is a name with its number three times over, and no list of one', () => {
    expect(read([0, at(50, plain('HD 3 AC 12 Move 120 (60) swim'))])).toEqual(['HD|3', 'AC|12', 'Move|120 (60) swim']);
  });
});

describe('rows that say more read across than down', () => {
  it('are names with their number, and beside each what it does', () => {
    expect(read([0, at(50, plain('Claws +8')), at(200, plain('Close, damage 6'))], [14, at(50, plain('Scythe +12')), at(200, plain('Close, damage 12'))], [28, at(50, plain('Howl +4')), at(200, plain('Far, all who hear it flee'))]).join(' ').replace(/\|/g, ' '))
      .toBe('Claws +8 Close, damage 6 Scythe +12 Close, damage 12 Howl +4 Far, all who hear it flee');
  });
});

describe('a stretch read across for want of clear columns', () => {
  it('is sure of nothing, and gives a token no number', () => {
    const rows = [['Level', '4'], ['Mass', '15L'], ['Kind', 'NA'], ['Guard', '35'], ['Ward', '40'], ['Hit Points', '60'], ['1st Strike', '75 or more'], ['2nd Strike', 'Bell, trap'], ['Lore', '10'], ['Wit', '20']];
    const lines: Set[] = [{ x: 50, y: 50, runs: [bold('Marsh Hound', { size: 14 })] }, ...rows.map(([left = '', right = ''], row) => ({ x: 50, y: 70 + row * 20, runs: [at(50, plain(left)), at(170, plain(right))] }))];
    const { blocks, tokens } = readSchema(printed(lines), [framed({ page: 0, rect: [40, 48, 400, 290] })], noGlyphs);
    const said = (blocks[0]?.items ?? []).slice(1).map((item) => `${item.label ?? ''} ${item.value}`.trim());
    expect(said).toEqual(rows.map((row) => row.join(' ')));
    expect(new Set(blocks[0]?.items.slice(1).map((item) => item.doubt))).toEqual(new Set(['its columns are not clear']));
    expect(tokens[0]?.['hit-points']?.value ?? null).toBeNull();
  });
});

describe('numbers that count up beside a text', () => {
  it('stand before the lines nearest to them, at the middle of an entry', () => {
    expect(read([0, at(80, plain('A brawl breaks out in the yard and'))], [6, at(50, plain('1'))], [12, at(80, plain('all of you are in it.'))], [36, at(80, plain('Nobody can say who began it, or'))], [42, at(50, plain('2'))], [48, at(80, plain('what it was about.'))], [72, at(80, plain('The hound is gone and so is the'))], [78, at(50, plain('3'))], [84, at(80, plain('supper you left out.'))]))
      .toEqual(['1 A brawl breaks out in the yard and all of you are in it.', '2 Nobody can say who began it, or what it was about.', '3 The hound is gone and so is the supper you left out.']);
  });
});

describe('names each with several numbers', () => {
  it('keep their own, whatever head stands over the numbers', () => {
    const row = (y: number, ...texts: readonly string[]): readonly [number, ...Set['runs']] => [y, ...texts.map((text, column) => at(50 + column * 30, plain(text)))];
    expect(read([0, ...['MOD', 'SAVE', 'MOD', 'SAVE'].map((text, column) => at([110, 140, 230, 260][column] ?? 0, plain(text, { size: 6 })))], row(12, 'STR', '8', '-1', '-1', 'DEX', '15', '+2', '+2'), row(26, 'CON', '11', '+0', '+0', 'INT', '3', '-4', '-4')).slice(-4))
      .toEqual(['STR|8 -1 -1', 'DEX|15 +2 +2', 'CON|11 +0 +0', 'INT|3 -4 -4']);
  });
});
