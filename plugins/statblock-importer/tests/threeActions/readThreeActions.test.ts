import { describe, expect, it } from 'vitest';
import { grammarStatblock } from '../../src/textReader/threeActions/grammarStatblock';
import { CREATURE_TEMPLATE, HAZARD_TEMPLATE, printsThreeActions, readThreeActions } from '../../src/textReader/threeActions/readThreeActions';
import { BEASTS, beastPage, bold, plain, printed, type Print } from '../bookSchema/printedPage';

/** The statblocks of the game whose turns have three actions, by their grammar, on invented creatures. */

type Runs = readonly (Print & { readonly at?: number })[];
const page = (lines: readonly Runs[], x = 50, on = 0) => lines.map((runs, at) => ({ x, y: 40 + 12 * at, page: on, runs }));
const read = (lines: readonly Runs[]) => {
  const found = readThreeActions(printed(page(lines)));
  if (!found) throw new Error('Nothing was read.');
  return { ...found, flags: found.doubts.map(({ flag }) => flag) };
};

const HEAD: readonly Runs[] = [
  [bold('MARSH LURKER'), bold('CREATURE 3', { })],
  [bold('UNCOMMON'), bold('SMALL', { }), bold('BEAST')].map((run, at) => ({ ...run, at: 50 + 90 * at })),
  [bold('Perception'), plain('+9 (+11 to hear); darkvision, scent (imprecise) 30 feet')],
  [bold('Languages'), plain('Common, Reedish')],
  [bold('Skills'), plain('Athletics +8, Marsh Lore +5')],
  [bold('Str'), plain('+3,'), bold('Dex'), plain('+4,'), bold('Con'), plain('+2,'), bold('Int'), plain('–2,'), bold('Wis'), plain('+0,'), bold('Cha'), plain('–1')],
  [bold('Reed Speech'), plain('(primal) The lurker talks with reeds.')],
  [bold('Items'), plain('net')],
];
const DEFENCES: readonly Runs[] = [
  [bold('AC'), plain('18 (20 in reeds), all-around vision (page 9);'), bold('Fort'), plain('+7 (+9 vs. Trip),'), bold('Ref'), plain('+10,'), bold('Will'), plain('+ 6; +1 status to all')],
  [plain('saves vs. magic')],
  [bold('HP'), plain('45, slow mending 5, mire form;'), bold('Hardness'), plain('2;'), bold('Immunities'), plain('poison, sleep;'), bold('Weaknesses')],
  [plain('fire 5')],
  [bold('Mire Form'), plain('[reaction]'), plain('(earth, water)'), bold('Trigger'), plain('The lurker is hit;')],
  [bold('Effect'), plain('It sinks away.')],
];
const DEEDS: readonly Runs[] = [
  [bold('Speed'), plain('25 feet, swim 30 feet')],
  [bold('Melee'), plain('[one-action]'), plain('+1 striking claw +11 (agile, reach 10 feet),'), bold('Damage')],
  [plain('1d8+5 slashing plus Grab')],
  [bold('Ranged'), plain('[one-action]'), plain('spit +12,'), bold('Effect'), plain('sticky mud')],
  [bold('Primal Innate Spells'), plain('DC 19, attack +11;'), bold('2nd'), plain('mist;'), bold('Cantrips (1st)')],
  [plain('light')],
  [bold('Drag Under'), plain('[two-actions]'), plain('The target attempts a DC 20 save.')],
  [bold('Critical Success'), plain('Nothing happens.')],
  [bold('Failure'), plain('It is grabbed.')],
];

describe('a creature', () => {
  it('reads a printed list as a list, each entry with one bullet', () => {
    const lines = printed(page([...HEAD, ...DEFENCES, [bold('Speed'), plain('25 feet')], [bold('Reed Song'), plain('It picks one.')], [plain('\u00b7'), bold('Low'), plain('Sleep.')], [plain('\u00b7 High Fear.')]]));
    const listed = lines.map((line) => ({ ...line, bullet: line.text.startsWith('\u00b7') }));
    expect(readThreeActions(listed)?.fields.offensive_abilities).toMatchObject([{ name: 'Reed Song', desc: 'It picks one.\n- Low Sleep.\n- High Fear.' }]);
  });

  it('keeps the number its line of Hit Points gives an ability that is printed without one', () => {
    const { fields } = read([...HEAD, ...DEFENCES.slice(0, 2), [bold('HP'), plain('45, deep mending 25')], [bold('Deep Mending'), plain('It ends in dry air.')], ...DEEDS]);
    expect(fields.defensive_abilities).toEqual([{ name: 'All-around vision', desc: '(page 9)' }, { name: 'Deep Mending', desc: 'It ends in dry air.' }]);
    expect(fields.save_notes).toContain('deep mending 25');
  });

  it('is read as far as it goes where a page ends before its defences, and asks for the rest', () => {
    const { template, fields, flags } = read(HEAD);
    expect([template, fields.name, fields.level, fields.perception]).toEqual([CREATURE_TEMPLATE, 'Marsh Lurker', 3, 9]);
    expect(flags).toEqual(expect.arrayContaining(['field-check:ac', 'field-check:hp', 'field-check:speed']));
  });

  it('is read into the creature template, each ability in the part of the statblock it is printed in', () => {
    const { template, fields, flags } = read([...HEAD, ...DEFENCES, ...DEEDS]);
    expect(template).toBe(CREATURE_TEMPLATE);
    expect(flags).toEqual([]);
    expect(fields).toEqual({
      name: 'Marsh Lurker', level: 3, rarity: 'Uncommon', size: 'Small', traits: ['Beast'],
      perception: 9, senses: '(+11 to hear); darkvision, scent (imprecise) 30 feet', languages: 'Common, Reedish', skills: 'Athletics +8, Marsh Lore +5',
      attributes: [3, 4, 2, -2, 0, -1], items: 'net',
      ac: 18, fort: 7, ref: 10, will: 6, hp: 45, hardness: 2, immunities: 'poison, sleep', weaknesses: 'fire 5',
      save_notes: 'AC (20 in reeds); Fort (+9 vs. Trip); +1 status to all saves vs. magic', speed: '25 feet, swim 30 feet',
      interaction_abilities: [{ name: 'Reed Speech', desc: '(primal) The lurker talks with reeds.' }],
      defensive_abilities: [
        { name: 'All-around vision', desc: '(page 9)' }, { name: 'Slow mending 5' },
        { name: 'Mire Form', cost: '↺', traits: ['earth', 'water'], desc: 'Trigger The lurker is hit; Effect It sinks away.' },
      ],
      strikes: [
        { name: '+1 striking claw', type: 'Melee', cost: '◆', bonus: '+11', traits: ['agile', 'reach 10 feet'], damage: '1d8+5 slashing plus Grab' },
        { name: 'spit', type: 'Ranged', cost: '◆', bonus: '+12', damage: 'sticky mud' },
      ],
      spellcasting: [{ name: 'Primal Innate Spells', dc: 19, attack: '+11', desc: '2nd mist; Cantrips (1st) light' }],
      offensive_abilities: [{ name: 'Drag Under', cost: '◆◆', desc: 'The target attempts a DC 20 save.\nCritical Success Nothing happens.\nFailure It is grabbed.' }],
    });
  });

  it('says of each number that every creature has and this one does not that it is missing, and of letters the font does not say that they are', () => {
    const { fields, flags } = read([...HEAD.slice(0, 5), DEFENCES[0] ?? [], [bold('Speed'), plain('swi\ufffd 30 feet')]]);
    expect(fields).not.toHaveProperty('hp');
    expect(flags).toEqual(['field-check:attributes', 'field-check:hp', 'print-letters:speed']);
  });

  it('keeps an attack it cannot take apart whole, and says so', () => {
    const { fields, flags } = read([...HEAD, ...DEFENCES, [bold('Melee'), plain('see the text')], ...DEEDS.slice(0, 1)]);
    expect(fields.strikes).toEqual([{ type: 'Melee', desc: 'see the text' }]);
    expect(flags).toEqual(['field-check:strikes.0']);
  });

  it('keeps the first body\u2019s hit points and the other\u2019s beside them, unsure', () => {
    const { fields, flags } = read([...HEAD, DEFENCES[0] ?? [], [bold('HP'), plain('(body) 90')], [bold('HP'), plain('(head) 15; '), bold('Weaknesses'), plain('cold 5')], DEEDS[0] ?? []]);
    expect(fields).toMatchObject({ hp: 90, weaknesses: 'cold 5', save_notes: expect.stringContaining('HP (head) 15') as string });
    expect(flags).toEqual(['field-check:hp']);
  });
});

describe('a hazard', () => {
  const NAME: Runs = [bold('SINGING STAIRS'), bold('HAUNT 4')];

  it('is read into the hazard template', () => {
    const { template, fields } = read([
      NAME, [bold('Complexity'), plain('Simple')], [bold('Stealth'), plain('DC 20')], [bold('Description'), plain('The stairs hum.')], [bold('Disable'), plain('DC 22 Performance')],
      [bold('AC'), plain('14;'), bold('Fort'), plain('+9,'), bold('Ref'), plain('+5')], [bold('Hardness'), plain('10;'), bold('HP'), plain('30 (BT 15)')],
      [bold('Lullaby Trigger'), plain('Someone climbs.')], [bold('Reset'), plain('1 hour')],
    ]);
    expect(template).toBe(HAZARD_TEMPLATE);
    expect(fields).toMatchObject({
      name: 'Singing Stairs', level: 4, stealth: 'DC 20', description: 'The stairs hum.', disable: 'DC 22 Performance', ac: 14, fort: 9, ref: 5, hardness: 10, hp: 30, bt: 15, reset: '1 hour',
      actions: [{ name: 'Complexity', desc: 'Simple' }, { name: 'Lullaby', desc: 'Trigger Someone climbs.' }],
    });
  });

  it('that is all prose keeps it as its description', () => {
    expect(read([NAME, [bold('MENTAL')], [plain('A tune nobody forgets.')]]).fields).toEqual({ name: 'Singing Stairs', level: 4, traits: ['Mental'], description: 'A tune nobody forgets.' });
  });
});

describe('statblocks of other games', () => {
  it('are not of this grammar, on their page or by themselves', () => {
    const lines = printed(beastPage(BEASTS).lines);
    expect([printsThreeActions(lines), readThreeActions(lines.slice(0, 6))]).toEqual([false, null]);
    expect(printsThreeActions(printed(page([...HEAD, ...DEFENCES, ...DEEDS])))).toBe(true);
  });
});

describe('a box on the page', () => {
  const upper = [...HEAD, ...DEFENCES];
  const rect = (lines: number) => [40, 38, 560, 40 + 12 * lines] as const;

  it('is read from top to bottom whatever order its lines come in, and on into its second part on the next page, each value placed on its own', () => {
    const lines = printed([...page(upper), ...page(DEEDS, 50, 1)]);
    const shuffled = [...lines.slice(8), ...lines.slice(0, 8)].map((line, index) => ({ ...line, index }));
    const got = grammarStatblock(shuffled, { parts: [{ page: 0, rect: rect(upper.length) }, { page: 1, rect: rect(DEEDS.length) }] });
    expect(got).toMatchObject({ templateId: CREATURE_TEMPLATE, doubts: [], fields: { name: 'Marsh Lurker', hp: 45, speed: '25 feet, swim 30 feet' } });
    expect(got?.regions).toMatchObject({ hp: [[expect.any(Number), 40 + 12 * 10, expect.any(Number), 50 + 12 * 10]] });
    expect([Object.keys(got?.regions ?? {}).includes('speed'), got?.regionsBeyond?.[1]]).toEqual([false, expect.objectContaining({ speed: expect.any(Array) as unknown, 'strikes.1': expect.any(Array) as unknown })]);
  });

  it('over two statblocks holds the first and says that there may be two', () => {
    const both = [...upper, ...DEEDS, ...HEAD, ...DEFENCES];
    const got = grammarStatblock(printed(page(both)), { parts: [{ page: 0, rect: rect(both.length) }] });
    expect([got?.doubts.map(({ flag }) => flag), (got?.fields.strikes as unknown[]).length]).toEqual([['box-of-two'], 2]);
  });
});
