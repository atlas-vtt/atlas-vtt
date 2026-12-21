import { describe, expect, it } from 'vitest';
import { FIVE_E_2024_MONSTER } from '../../src/atlasModel/statblocks/presets/fiveE2024';
import { compileReader } from '../../src/textReader/align/patternReader';

const template = FIVE_E_2024_MONSTER.template;
const fields = new Map(template.fields.map((field) => [field.key, field]));
const reader = (pattern: string): ReturnType<typeof compileReader> => compileReader(pattern, fields, template.lookups);

describe('pattern readers', () => {
  it('reads a type line into its fields, optional parts left out where absent', () => {
    expect(reader('{size} {type}[ ({subtype})][, {alignment}]')?.read('Large Aberration, Lawful Evil')?.values).toEqual({ size: 'Large', type: 'Aberration', alignment: 'Lawful Evil' });
    expect(reader('{size} {type}[ ({subtype})][, {alignment}]')?.read('Medium Humanoid (Elf), Neutral')?.values).toEqual({ size: 'Medium', type: 'Humanoid', subtype: 'Elf', alignment: 'Neutral' });
  });

  it('never ends a choice option inside a word (SRD "Huge or Smaller Construct")', () => {
    const type = reader('{size} {type}[ ({subtype})][, {alignment}]');
    expect(type?.read('Huge or Smaller Construct, Unaligned')?.values).toEqual({ size: 'Huge', type: 'or Smaller Construct', alignment: 'Unaligned' });
    expect(type?.read('Medium or Small Humanoid, Neutral')?.values).toEqual({ size: 'Medium or Small', type: 'Humanoid', alignment: 'Neutral' });
  });

  it('checks derived parts by writing the values back', () => {
    const initiative = reader('{initiative|signed} ({=initiative + 10})');
    expect(initiative?.read('+2 (12)')).toMatchObject({ values: { initiative: 2 }, checked: true, derived: true });
    expect(initiative?.read('+2 (13)')).toMatchObject({ values: { initiative: 2 }, checked: false });
    const cr = reader('{cr}[ (XP {cr|lookup:xp}; PB {cr|lookup:pb})]');
    expect(cr?.read('1 (XP 200; PB +2)')).toMatchObject({ values: { cr: 1 }, checked: true });
    expect(cr?.read('10 (XP 5,900, or 7,200 in lair; PB +4)')?.checked).toBe(false);
  });

  it('inverts a join and says when a lone part is a guess', () => {
    const immunities = reader('{damage_immunities, condition_immunities|join:; }');
    expect(immunities?.read('Poison; Charmed, Poisoned')).toMatchObject({ values: { damage_immunities: 'Poison', condition_immunities: 'Charmed, Poisoned' }, ambiguous: false });
    expect(immunities?.read('Frightened')?.ambiguous).toBe(true);
  });

  it('reads a value with dice and declines what does not fit', () => {
    const hp = reader('{hp}[ ({hit_dice})]');
    expect(hp?.read('33 (6d8 + 6)')?.values).toEqual({ hp: 33, hit_dice: '6d8 + 6' });
    expect(hp?.read('none of these')).toBeNull();
    expect(hp?.anchored).toBe(true);
    expect(reader('{name}')?.anchored).toBe(false);
  });

  it('declines filters it cannot invert', () => {
    expect(reader('{stats|count}')).toBeNull();
  });
});
