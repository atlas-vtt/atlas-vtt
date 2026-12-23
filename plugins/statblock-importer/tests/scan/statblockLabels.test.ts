import { describe, expect, it } from 'vitest';
import { looked, pick, read } from './houndReading';
import type { FixtureLine, HoundParts } from './syntheticBox';

/**
 * The type line and the labelled lines of a statblock written by hand, the challenge rating among
 * them, as the statblock reader reads them.
 */

describe('the type line', () => {
  it.each([
    ['Large Aberration (Shapechanger), Lawful Evil', { size: 'Large', type: 'Aberration', subtype: 'Shapechanger', alignment: 'Lawful Evil' }],
    ['Medlum or Small Humanoid , Neutral', { size: 'Medium or Small', type: 'Humanoid', alignment: 'Neutral' }],
    ['Huge or Smaller Construct, Unaligned', { size: 'Huge or Smaller', type: 'Construct', alignment: 'Unaligned' }],
    ['Large or Larger Beast (Swarm), Unaligned', { size: 'Large or Larger', type: 'Beast', subtype: 'Swarm', alignment: 'Unaligned' }],
    ['Small Smaller thing', { size: 'Small', type: 'Smaller thing' }],
    ['Gargantuan Dragon, Chaotic Evil', { size: 'Gargantuan', type: 'Dragon', alignment: 'Chaotic Evil' }],
    ['Hugc Giant, Neutral Evil', { size: 'Huge', type: 'Giant', alignment: 'Neutral Evil' }],
  ])('reads %j', (line, expected) => {
    const { fields } = read({ type: [line] });
    expect({ size: fields.size, type: fields.type, subtype: fields.subtype, alignment: fields.alignment }).toEqual({ subtype: undefined, alignment: undefined, ...expected });
  });

  it('is none, and flagged, where no line with a size stands above the armour class', () => {
    expect(read({ type: ['Swarm of bats'] }).flags).toEqual(['no-meta']);
  });
});

describe('the labelled lines', () => {
  const labels = (...lines: (string | FixtureLine)[]): Partial<HoundParts> => ({ labels: [...lines, 'CR 1/4 (XP 50; PB +2)'] });

  it('reads a long label a letter off', () => {
    expect(read(labels('Langvages Common, Draconic')).fields.languages).toBe('Common, Draconic');
  });

  it('takes a label whose capital read small where the embedded layer has the label', () => {
    expect(read(labels({ text: 'skills Stealth +6', layer: 'Skills Stealth +6' })).fields.skillsaves).toEqual([{ stealth: 6 }]);
    expect(read(labels({ text: 'skills of stealth are theirs', layer: 'skills of stealth are theirs' })).fields.skillsaves).toBeUndefined();
    expect(read(labels({ text: 'senses of the hound', layer: 'Languages Common' })).fields.senses).toBeUndefined();
  });

  it('reads a skill’s bonus with its sign', () => {
    expect(read(labels('Skills Perception +2, Stealth -1')).fields.skillsaves).toEqual([{ perception: 2 }, { stealth: -1 }]);
  });

  it('reads a challenge rating that runs on in the next line', () => {
    expect(pick(read({ labels: ['Senses Passive Perception 12', 'CR 21 (XP 33,000, or 41,000 in', 'lair; PB +7)'] }), 'cr')).toEqual({ fields: { cr: '21' }, flags: [] });
  });

  it('gives a line that runs on from the one above no label of its own', () => {
    expect(read(labels('Senses Passive Perception 12', 'Languages Common, Giant')).fields.languages).toBe('Common, Giant');
    const run = read(labels('Senses Passive Perception 12', { text: 'Languages Common, Giant', indent: 40 })).fields;
    expect(run.languages).toBeUndefined();
    expect(run.senses).toBe('Passive Perception 12 Languages Common, Giant');
  });
});

describe('the challenge rating', () => {
  const cr = (text: string): Partial<HoundParts> => ({ labels: ['Senses Passive Perception 12', 'Languages None', text] });

  it.each([
    ['rating, points and bonus that agree', 'CR 10 (XP 5,900; PB +4)', '10', []],
    ['a fraction', 'CR 1/4 (XP 50; PB +2)', '1/4', []],
    ['a rating of 0 with no points or with ten', 'CR 0 (XP 0 or 10; PB +2)', '0', []],
    ['a rating of 0 read as a letter', 'CR O (XP 0; PB +2)', '0', []],
    ['a rating of 0 with ten points', 'CR 0 (XP 10; PB +2)', '0', []],
    ['a rating whose points are another’s, flagged', 'CR 1 (XP 0; PB +2)', '1', ['cr-xp-differ']],
    ['the points outside the lair', 'CR 21 (XP 33,000, or 41,000 in lair; PB +7)', '21', []],
    ['no word of an object’s own, flagged', 'CR constructor (PB +2)', 'constructor', ['cr-unread']],
    ['a letter for a digit', 'CR l2 (XP 8,400; PB +4)', '12', []],
    ['a letter for a digit in a fraction', 'CR I/2 (XP 100; PB +2)', '1/2', []],
    ['the rating from the points where it was not read', 'CR ? (XP 1,800; PB +3)', '5', []],
    ['the rating from the points where none stands', 'CR (XP 450; PB +2)', '2', []],
    ['a fraction whose stroke was lost', 'CR 14 (XP 50; PB +2)', '1/4', []],
    ['an eighth whose stroke was lost', 'CR 8 (XP 25; PB +2)', '1/8', []],
    ['a rating whose points are another rating’s, flagged', 'CR 7 (XP 5,900; PB +3)', '7', ['cr-xp-differ']],
    ['a bonus the rating does not give, flagged', 'CR 5 (XP 1,800; PB +5)', '5', ['pb-differs']],
    ['what stands where nothing tells the rating, flagged', 'CR ?? (PB +2)', '??', ['cr-unread']],
    ['a companion’s', 'CR None (XP 0; PB equals your Proficiency Bonus)', 'None', []],
    ['a companion’s with a digit for a letter', 'CR N0ne', 'None', []],
    ['the label spelled out', 'Challenge 21 (XP 33,000, or 41,000 in lair; PB +7)', '21', []],
    ['the label glued to a rating of 0', 'CRO (XP 10; PB +2)', '0', []],
  ] as const)('reads %s', (_case, line, value, flags) => {
    expect(pick(read(cr(line)), 'cr')).toEqual({ fields: { cr: value }, flags });
  });

  it('is flagged where no line gives it', () => {
    expect(read({ labels: ['Senses Passive Perception 12', 'Languages None'] }).flags).toEqual(['no-cr']);
  });

  it.each([
    ['each number that makes rating, points and bonus agree', 'CR 7 (XP 5,900; PB +3)', { 7: '10', '5,900;': '5,900', '+3)': '+4' }, '10'],
    ['the points that agree with our rating', 'CR 7 (XP 5,900; PB +3)', { 7: '7', '5,900;': '2,900,', '+3)': '+3)' }, '7'],
    ['the rating where the line reads none', 'CR ?? (PB +2)', { '??': '1/4' }, '1/4'],
  ] as const)('takes from second looks %s', (_case, line, looks, value) => {
    expect(pick(looked(cr(line), looks), 'cr')).toEqual({ fields: { cr: value }, flags: [] });
  });

  it('drops the flag where a look reads the bonus the rating gives', () => {
    expect(pick(looked(cr('CR 5 (XP 1,800; PB +5)'), { 5: '5', '1,800;': '1,800', '+5)': '+3' }), 'cr')).toEqual({ fields: { cr: '5' }, flags: [] });
  });

  it.each([
    ['the same', { 7: '7', '5,900;': '5,900', '+3)': '+3' }],
    ['nothing', {}],
    ['no such numbers', { 7: 'd8', '5,900;': '+', '+3)': '(3d6)' }],
  ] as const)('keeps its reading and its flag where the looks read %s', (_case, looks) => {
    expect(pick(looked(cr('CR 7 (XP 5,900; PB +3)'), looks), 'cr')).toEqual({ fields: { cr: '7' }, flags: ['cr-xp-differ'] });
  });

  it('keeps its reading and its flag where the looks agree in two ways that give different ratings', () => {
    // our rating with the look's points is a 7, the look's rating with our points a 10
    expect(pick(looked(cr('CR 7 (XP 5,900)'), { 7: '10', '5,900)': '2,900' }), 'cr')).toEqual({ fields: { cr: '7' }, flags: ['cr-xp-differ'] });
  });

  it('asks for no look while the line agrees with itself', () => {
    expect(looked(cr('CR 10 (XP 5,900; PB +4)'), {}).asked).toEqual([]);
  });
});

describe('where the numbers of the challenge line are looked at again', () => {
  const asked = (line: string): string[] => looked({ labels: ['Senses Passive Perception 12', line] }, {}).asked;

  it('looks at no word of the points for a rating that was not read', () => {
    expect(asked('CR (XP 455; PB +2)')).not.toContain('(XP');
  });

  it('finds the points and the bonus where their labels run into them', () => {
    expect(asked('CR 7 (XP5,900; PB+3)')).toEqual(['7', '(XP5,900;', 'PB+3)']);
  });
});
