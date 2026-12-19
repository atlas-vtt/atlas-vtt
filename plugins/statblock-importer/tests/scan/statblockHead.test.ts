import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import { looked, PAGE, pick, read } from './houndReading';
import { houndWith, type FixtureLine, type HoundParts } from './syntheticBox';

/**
 * The head of a statblock written by hand: its armour class, initiative and hit points, as the
 * statblock reader settles them over the recogniser, the layer and second looks.
 */

function armorLine(armor: string, layer?: string, initiative = '+2 (12)'): FixtureLine {
  return { text: `AC ${armor} Initiative ${initiative}`.replace(/\s+/g, ' '), ...(layer === undefined ? {} : { layer }) };
}

describe('a whole statblock written by hand', () => {
  it('reads every value, with no doubt and no look wanted', () => {
    const { fields, flags, wanted } = readStatblock([houndWith()], PAGE);
    expect({ fields, flags, wanted }).toEqual({
      fields: {
        name: 'Marsh Hound', size: 'Medium', type: 'Beast', alignment: 'Unaligned', ac: 13, initiative: 2, hp: 11, hit_dice: '2d8 + 2', speed: '40 ft., Swim 20 ft.',
        stats: [14, 14, 12, 3, 11, 6], skillsaves: [{ perception: 2 }, { stealth: 4 }], senses: 'Passive Perception 12', languages: 'None', cr: '1/4',
        traits: [{ name: 'Keen Smell', desc: 'The hound has Advantage on any check that relies on smell.' }],
        actions: [{ name: 'Bite', desc: 'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.' }],
      },
      flags: [],
      wanted: [],
    });
  });
});

describe('the armour class', () => {
  it.each([
    ['a plain number', '15', undefined, 15, []],
    ['the layer’s plain number where ours is no number', 'I5', 'AC 15 Initiative +2 (12)', 15, []],
    ['the layer’s plain number where ours is none', '', 'AC 12 Initiative +2 (12)', 12, []],
    ['the layer’s number, flagged, where it is no plain one', '', 'AC l2 Initiative +2 (12)', 12, ['ac-from-layer']],
    ['the layer’s number, flagged, where it is no usual armour class', 'I5', 'AC 3 Initiative +2 (12)', 3, ['ac-from-layer']],
    ['ours, flagged, where nothing confirms it', 'I5', undefined, 15, ['ac-doubtful']],
    ['ours, flagged, where the layer reads a number more than a look-alike digit away', '15', 'AC 12 Initiative +2 (12)', 15, ['ac-differs:12']],
    ['ours, where the layer reads a look-alike digit', '17', 'AC 11 Initiative +2 (12)', 17, []],
    ['a companion’s as printed', '13 plus your Wisdom modifier', undefined, '13 plus your Wisdom modifier', []],
    ['the number without a speck after it', '11 .', 'AC 11 . Initiative +2 (12)', 11, []],
  ] as const)('reads %s', (_case, armor, layer, ac, flags) => {
    expect(pick(read({ armor: [armorLine(armor, layer)] }), 'ac')).toEqual({ fields: { ac }, flags });
  });

  it('is none and flagged where nothing reads it', () => {
    expect(pick(read({ armor: [armorLine('')] }), 'ac')).toEqual({ fields: {}, flags: ['ac-unread'] });
  });

  it('asks for no second look while ours and the layer agree, or only one of them reads a plain number', () => {
    expect(looked({ armor: [armorLine('15', 'AC 15 Initiative +2 (12)')] }, {}).asked).toEqual([]);
    expect(looked({ armor: [armorLine('15')] }, {}).asked).toEqual([]);
    expect(looked({ armor: [armorLine('13 plus your Wisdom modifier', 'AC 18 Initiative +2 (12)')] }, {}).asked).toEqual([]);
  });

  it.each([
    ['ours where the look reads it too', '15', 'AC 12', '15', 15],
    ['the layer’s where the look reads it too', '15', 'AC 12', '12', 12],
    ['the layer’s look-alike where the look reads it', '17', 'AC 11', '11', 11],
    ['the look’s plain number for ours that was none', 'I5', undefined, '15', 15],
    ['the layer’s unusual number where the look reads it', 'I5', 'AC 3', '3', 3],
  ] as const)('settles on the number two of three readings share, without a flag: %s', (_case, armor, layer, look, ac) => {
    const reading = looked({ armor: [armorLine(armor, layer && `${layer} Initiative +2 (12)`)] }, { [armor]: look });
    expect(pick(reading, 'ac')).toEqual({ fields: { ac }, flags: [] });
  });

  it.each(['18', '', '+5', '1 5', '45', '0'])('keeps its choice and its flag where the look reads %j', (look) => {
    expect(pick(looked({ armor: [armorLine('15', 'AC 12 Initiative +2 (12)')] }, { 15: look }), 'ac')).toEqual({ fields: { ac: 15 }, flags: ['ac-differs:12'] });
  });

  it('keeps ours where the look reads a third number and ours was a look-alike of the layer’s', () => {
    expect(pick(looked({ armor: [armorLine('17', 'AC 11 Initiative +2 (12)')] }, { 17: '14' }), 'ac')).toEqual({ fields: { ac: 17 }, flags: [] });
  });

  it('lets no two readings that lost a digit outvote the layer that has it', () => {
    expect(pick(looked({ armor: [armorLine('1', 'AC 11 Initiative +2 (12)')] }, { 1: '1' }), 'ac')).toEqual({ fields: { ac: 1 }, flags: ['ac-differs:11'] });
    expect(pick(looked({ armor: [armorLine('5', 'AC 15 Initiative +2 (12)')] }, { 5: '5' }), 'ac')).toEqual({ fields: { ac: 5 }, flags: ['ac-differs:15'] });
    expect(pick(looked({ armor: [armorLine('18', 'AC 1 Initiative +2 (12)')] }, { 18: '18' }), 'ac')).toEqual({ fields: { ac: 18 }, flags: [] });
  });

  it('takes the look’s number for ours that was no number and keeps the flag; keeps ours where the look reads none', () => {
    expect(pick(looked({ armor: [armorLine('T')] }, { T: '11' }), 'ac')).toEqual({ fields: { ac: 11 }, flags: ['ac-doubtful'] });
    for (const look of ['', '+5', '45']) expect(pick(looked({ armor: [armorLine('I5')] }, { I5: look }), 'ac')).toEqual({ fields: { ac: 15 }, flags: ['ac-doubtful'] });
  });

  it('flags the layer’s number where ours was none and the look reads another, and not where the look lost a digit of it', () => {
    expect(pick(looked({ armor: [armorLine('TT', 'AC 17 Initiative +2 (12)')] }, { TT: '11' }), 'ac')).toEqual({ fields: { ac: 17 }, flags: ['ac-from-layer'] });
    expect(pick(looked({ armor: [armorLine('TT', 'AC 17 Initiative +2 (12)')] }, { TT: '' }), 'ac')).toEqual({ fields: { ac: 17 }, flags: [] });
    expect(pick(looked({ armor: [armorLine('T', 'AC 11 Initiative +2 (12)')] }, { T: '1' }), 'ac')).toEqual({ fields: { ac: 11 }, flags: [] });
  });
});

describe('the initiative', () => {
  const at = (initiative: string, layer?: string): Partial<HoundParts> => ({ armor: [armorLine('13', layer, initiative)] });

  it.each([
    ['checked where modifier and score agree', '+2 (12)', undefined, 2, []],
    ['checked with a minus', '−1 (9)', undefined, -1, []],
    ['unchecked from the modifier alone', '+3', undefined, 3, ['initiative-unchecked']],
    ['unchecked from the score alone', '(14)', undefined, 4, ['initiative-unchecked']],
    ['unchecked from a score whose modifier was misread', '42 (12)', undefined, 2, ['initiative-unchecked']],
    ['checked where the layer votes for it', '42 (12)', 'AC 13 Initiative +2 (12)', 2, []],
    ['checked where the layer misread another digit', '+2 (l2)', 'AC 13 Initiative +2 (72)', 2, []],
    ['unchecked where modifier and score differ', '+7 (12)', undefined, 7, ['initiative-unchecked']],
    ['checked by a layer with small Ls, a sign apart and a score spaced out', '+1 (17)', 'AC 13 lnitiative + l (l l)', 1, []],
    ['checked by a layer with a stop in the score', '+1 (17)', 'AC 13 Initiative +1 (1.l)', 1, []],
    ['checked with Advantage where both readings have it', '+7 (22)', 'AC 13 Initiative +7 (22)', 7, []],
    ['checked with Advantage and a minus where both readings have it', '−5 (10)', 'AC 13 Initiative -5 (10)', -5, []],
    ['unchecked with Advantage from one reading', '+7 (22)', undefined, 7, ['initiative-unchecked']],
    ['unchecked where Advantage is a look-alike digit from a plain score', '+2 (17)', 'AC 13 Initiative +2 (17)', 2, ['initiative-unchecked']],
    ['unchecked where no reading agrees with itself', '+3 (18)', 'AC 13 Initiative 8 (13)', 3, ['initiative-unchecked']],
    ['unchecked where as many readings give another modifier', '+11 (27)', 'AC 13 Initiative +17 (27)', 17, ['initiative-unchecked']],
    ['unchecked where the layer and ours each have one misread number', '+7 (12)', 'AC 13 Initiative +2 (12)', 2, ['initiative-unchecked']],
  ] as const)('is %s', (_case, initiative, layer, value, flags) => {
    expect(pick(read(at(initiative, layer)), 'initiative')).toEqual({ fields: { initiative: value }, flags });
  });

  it('is none where nothing stands after its label', () => {
    expect(pick(read(at('')), 'initiative')).toEqual({ fields: {}, flags: [] });
  });

  it('asks for no second look once it is checked', () => {
    expect(looked(at('+2 (12)'), {}).asked).toEqual([]);
  });

  it.each([
    ['settled by a look where ours misread the modifier', '+7 (12)', 'AC 13 Initiative +2 (12)', '+2 (12)', 2, []],
    ['left unchecked by a look that reads nothing', '+7 (12)', 'AC 13 Initiative +2 (12)', '', 2, ['initiative-unchecked']],
    ['left with the stroke misread alike where the look reads ours again', '+11 (27)', 'AC 13 Initiative +17 (27)', '+11 (27)', 17, ['initiative-unchecked']],
    ['the look’s modifier where it reads another score', '+11 (27)', 'AC 13 Initiative +17 (27)', '+11 (21)', 11, ['initiative-unchecked']],
    ['checked by a look where the layer has none', '42 (12)', undefined, '+2 (12)', 2, []],
    ['checked by a look that adds the score', '+3', undefined, '+3 (13)', 3, []],
    ['checked by a look that adds the modifier', '(12)', undefined, '+2 (12)', 2, []],
    ['the look’s, unchecked, where it agrees with itself over our one number', '+3', undefined, '+5 (15)', 5, ['initiative-unchecked']],
    ['the look’s, unchecked, where ours does not agree with itself', '+7 (12)', undefined, '+2 (12)', 2, ['initiative-unchecked']],
    ['the look’s, unchecked, over ours and the layer’s single number', '+3', 'AC 13 Initiative 3', '+5 (15)', 5, ['initiative-unchecked']],
    ['ours, unchecked, where the look reads one other number', '+3', undefined, '+5', 3, ['initiative-unchecked']],
    ['ours, unchecked, where the look reads dice', '+3', undefined, '3d8 + 2', 3, ['initiative-unchecked']],
    ['ours, unchecked, where the look reads no initiative', '+3', undefined, '123', 3, ['initiative-unchecked']],
  ] as const)('is %s', (_case, initiative, layer, look, value, flags) => {
    const reading = looked(at(initiative, layer), { [initiative]: look });
    expect(pick(reading, 'initiative')).toEqual({ fields: { initiative: value }, flags });
  });
});

describe('the hit points', () => {
  const hp = (text: string): Partial<HoundParts> => ({ hp: [`HP ${text}`] });

  it.each([
    ['the points and the dice that give them', '81 (9d10 + 32)', { hp: 81, hit_dice: '9d10 + 32' }, []],
    ['letters for the digits they look like', '8l (9dl0 + 32)', { hp: 81, hit_dice: '9d10 + 32' }, []],
    ['dice whose d was read as a digit', '52 (848 + 16)', { hp: 52, hit_dice: '8d8 + 16' }, []],
    ['dice whose d was lost beside a digit', '60 (88 + 24)', { hp: 60, hit_dice: '8d8 + 24' }, []],
    ['dice whose count was misread', '44 (3d8 + 8)', { hp: 44, hit_dice: '8d8 + 8' }, []],
    ['dice whose count lost a digit', '104 (1d10 + 44)', { hp: 104, hit_dice: '11d10 + 44' }, []],
    ['a die that does not exist as the one a digit away', '17 (2d70 + 6)', { hp: 17, hit_dice: '2d10 + 6' }, []],
    ['a count with a letter for a digit', '95 (1Od12 + 30)', { hp: 95, hit_dice: '10d12 + 30' }, []],
    ['a letter and a space in the die', '27 (4dl 0 + 5)', { hp: 27, hit_dice: '4d10 + 5' }, []],
    ['dice with a minus', '7 (3d6 − 3)', { hp: 7, hit_dice: '3d6 − 3' }, []],
    ['dice that do not give the points, flagged', '99 (2d6 + 3)', { hp: 99, hit_dice: '2d6 + 3' }, ['hp-unchecked']],
    ['points without dice', '45', { hp: 45 }, []],
    ['a companion’s as printed', '5 plus five times your Ranger level', { hp: '5 plus five times your Ranger level' }, []],
  ] as const)('reads %s', (_case, text, fields, flags) => {
    expect(pick(read(hp(text)), 'hp', 'hit_dice')).toEqual({ fields, flags });
  });

  it('reads a companion’s that runs over two lines', () => {
    const lines = ['HP 5 plus five times your Ranger level (the beast has a', 'number of Hit Dice [d8s] equal to your Ranger level)'];
    expect(pick(read({ hp: lines }), 'hp')).toEqual({ fields: { hp: '5 plus five times your Ranger level (the beast has a number of Hit Dice [d8s] equal to your Ranger level)' }, flags: [] });
  });

  it('is none and flagged where nothing follows the label', () => {
    expect(read(hp('')).flags).toEqual(['no-hp']);
    expect(read({ hp: [] }).flags).toEqual(['no-hp']);
  });

  it('asks for no second look while the dice give the points', () => {
    expect(looked(hp('81 (9d10 + 32)'), {}).asked).toEqual([]);
    expect(looked(hp('45'), {}).asked).toEqual([]);
  });

  it.each([
    ['the points', '87 (9d10 + 32)', '81 (9d10 + 32)'],
    ['the dice', '81 (9d10 + 82)', '81 (9d10 + 32)'],
    ['the dice where the look reads only them', '81 (9d10 + 82)', '(9d10 + 32)'],
    ['the points where the look lost its spaces', '87 (9d10 + 32)', '81(9d10+32)'],
  ])('takes from a second look %s that make points and dice agree', (_case, text, look) => {
    expect(pick(looked(hp(text), { [text]: look }), 'hp', 'hit_dice')).toEqual({ fields: { hp: 81, hit_dice: '9d10 + 32' }, flags: [] });
  });

  it.each(['', '87 (9d10 + 82)', '+'])('keeps its reading and its flag where the look reads %j', (look) => {
    expect(pick(looked(hp('87 (9d10 + 82)'), { '87 (9d10 + 82)': look }), 'hp', 'hit_dice')).toEqual({ fields: { hp: 87, hit_dice: '9d10 + 82' }, flags: ['hp-unchecked'] });
  });

  it('keeps its reading and its flag where the look agrees in two ways: two statblocks, and nothing says which', () => {
    expect(pick(looked(hp('81 (9d10 + 35)'), { '81 (9d10 + 35)': '84 (9d10 + 32)' }), 'hp', 'hit_dice')).toEqual({ fields: { hp: 81, hit_dice: '9d10 + 35' }, flags: ['hp-unchecked'] });
  });
});
