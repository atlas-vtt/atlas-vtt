import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { FiveEFields, ReadContext, ScanBox } from '../../src/scan/scanTypes';
import { scanBoxOf, type CachedBox } from './scanLabFormat';
import { abilityRow, columnOf, TABLE_HEADING } from './syntheticBox';

/**
 * Whole statblock boxes as a scanned book gave them (`fixtures/README.md` names their source): the
 * recognised lines and the embedded layer's words, with the words of the page and of the book that
 * are near the name's (the others cannot bear on the reading).
 */

interface FixtureBox {
  readonly id: string;
  readonly box: CachedBox;
  readonly pageWords: readonly (readonly [string, number])[];
  readonly bookWords: readonly (readonly [string, number])[];
}

interface Expected {
  readonly fields: FiveEFields;
  readonly flags: readonly string[];
}

const dir = path.join(__dirname, 'fixtures');
const boxes = JSON.parse(readFileSync(path.join(dir, 'scanBoxes.json'), 'utf8')) as FixtureBox[];
const expected = JSON.parse(readFileSync(path.join(dir, 'scanBoxes.expected.json'), 'utf8')) as Record<string, Expected>;

function fixture(id: string): { box: ScanBox; context: ReadContext } {
  const found = boxes.find((box) => box.id === id);
  if (!found) throw new Error(`no fixture ${id}`);
  return { box: scanBoxOf(found.box), context: { pageWords: new Map(found.pageWords), bookWords: new Map(found.bookWords) } };
}

function read(id: string, parts = fixture(id).box.parts): { fields: FiveEFields; flags: string[] } {
  const { fields, flags } = readStatblock(parts, fixture(id).context);
  return { fields, flags };
}

describe('whole boxes of a scanned book', () => {
  it.each(boxes.map((box) => box.id))('%s reads in full as expected', (id) => {
    expect(read(id)).toEqual(expected[id]);
  });

  it('reads a single-column box', () => {
    expect(fixture('axe-beak').box.parts.map((part) => part.role)).toEqual(['column']);
    expect(read('axe-beak')).toMatchObject({ fields: { name: 'Axe Beak', size: 'Large', ac: 11, hp: 19, hit_dice: '3d10 + 3', stats: [14, 12, 12, 2, 10, 5], cr: '1/4' }, flags: [] });
  });

  it('reads a header band and two columns in order, legendary actions with the text that introduces them', () => {
    expect(fixture('adult-red-dragon').box.parts.map((part) => part.role)).toEqual(['header', 'column', 'column']);
    const { fields, flags } = read('adult-red-dragon');
    expect(flags).toEqual([]);
    expect(fields).toMatchObject({ name: 'Adult Red Dragon', size: 'Huge', type: 'Dragon', ac: 19, initiative: 12, hp: 256, hit_dice: '19d12 + 133', cr: '17' });
    expect(fields.stats).toEqual([27, 10, 25, 16, 13, 23]);
    expect(fields.saves).toEqual([{ dexterity: 6 }, { wisdom: 7 }]);
    expect(fields.actions?.map((entry) => entry.name)).toEqual(['Multiattack', 'Rend', 'Fire Breath (Recharge 5-6)', 'Spellcasting']);
    expect(fields.legendary_description).toMatch(/^Legendary Action Uses: 3 \(4 in Lair\)\. /);
    expect(fields.legendary_actions?.map((entry) => entry.name)).toEqual(['Commanding Presence', 'Fiery Rays', 'Pounce']);
  });

  it('settles the ability table with the embedded layer where the recognised numbers alone mislead', () => {
    const { parts } = fixture('berserker').box;
    const withoutLayer = parts.map((part) => ({ ...part, layer: [] }));
    expect(read('berserker').fields.stats).toEqual([16, 12, 17, 9, 11, 9]);
    expect(read('berserker', withoutLayer).fields.stats).not.toEqual([16, 12, 17, 9, 11, 9]);
  });

  it('reads on in the frame a statblock continues in', () => {
    const { parts } = fixture('succubus').box;
    expect(parts.map((part) => [part.role, part.continued])).toEqual([['column', undefined], ['column', true]]);
    const whole = read('succubus').fields;
    const firstFrame = read('succubus', parts.slice(0, 1)).fields;
    expect(whole.actions?.map((entry) => entry.name)).toEqual(['Multiattack', 'Fiendish Touch', 'Charm', 'Draining Kiss']);
    expect(whole.bonus_actions?.map((entry) => entry.name)).toEqual(['Shape-Shift']);
    expect(firstFrame.bonus_actions).toBeUndefined();
    expect(firstFrame.actions?.length).toBeLessThan(4);
  });

  it('settles a cell by the second looks the box brings, and asks for none it has', () => {
    const { box, context } = fixture('triceratops');
    const looks = box.parts.flatMap((part) => part.looks ?? []);
    // the armour class, where the layer read another number; the initiative, where it read another modifier; and Wisdom's score, modifier and save
    expect(looks.map((look) => look.text)).toEqual(['14', '-1 (9)', '11', '+0', '+0']);
    const looked = readStatblock(box.parts, context);
    expect(looked.flags).toEqual([]);
    expect(looked.wanted).toEqual([]);
    expect(looked.fields).toMatchObject({ ac: 14, initiative: -1, stats: [22, 9, 17, 2, 11, 5] });
    // without them the score the recogniser misread stands, flagged, the initiative is unchecked, and the reading asks about the same places
    const unlooked = readStatblock(box.parts.map(({ looks: _looks, ...part }) => part), context);
    expect(unlooked.fields).toMatchObject({ ac: 14, initiative: -1, stats: [22, 9, 17, 2, 10, 5] });
    expect(unlooked.flags).toEqual(['initiative-unchecked', 'WIS:doubtful']);
    expect(unlooked.wanted).toEqual(looks.map((look) => look.rect));
  });

  it('takes an apostrophe the layer has and a second look at the line reads, and leaves the word without them', () => {
    const { box, context } = fixture('water-elemental');
    const whelm = (parts: ScanBox['parts']): string => readStatblock(parts, context).fields.actions?.find((entry) => entry.name.startsWith('Whelm'))?.desc ?? '';
    const looks = box.parts.flatMap((part) => part.looks ?? []);
    // one look, at the line as text: each of its three pictures read the possessive
    expect(looks.map((look) => look.kind)).toEqual(['line']);
    expect(looks[0]?.text.split('\n')).toHaveLength(3);
    expect(readStatblock(box.parts, context).changes).toEqual([{ line: 26, from: 'elementals', to: "elemental's", rule: 'apostrophe' }]);
    expect(whelm(box.parts)).toMatch(/^Strength Saving Throw: DC 15, each creature in the elemental's space\./);
    const unlooked = box.parts.map(({ looks: _looks, ...part }) => part);
    expect(whelm(unlooked)).toMatch(/each creature in the elementals space\./);
    expect(readStatblock(unlooked, context).wanted).toEqual(looks.map((look) => ({ ...look.rect, kind: 'line' })));
    // the layer's reading alone does not do it
    expect(whelm(box.parts.map((part) => ({ ...part, looks: [] })))).toMatch(/elementals space/);
  });

  it('takes a plain armour class from the embedded layer and no experience points for a rating of 0', () => {
    const { fields, flags } = read('shrieker-fungus');
    expect(flags).toEqual([]);
    expect(fields).toMatchObject({ ac: 5, cr: '0' });
    expect(fields.reactions?.map((entry) => entry.name)).toEqual(['Shriek']);
  });
});

describe('a companion’s statblock', () => {
  const column = columnOf([
    'EMBER FINCH',
    'Tiny Elemental, Neutral',
    'AC 11 plus your Charisma modifier',
    'Initiative +3 (13)',
    'HP 4 plus three times your Warden level (the finch has a',
    'number of Hit Dice [d6s] equal to your Warden level)',
    'Speed 10 ft., Fly 50 ft.',
    TABLE_HEADING,
    abilityRow([['STR', '6', '-2', '-2'], ['DEX', '16', '+3', '+3'], ['CON', '12', '+1', '+1']]),
    abilityRow([['INT', '7', '-2', '-2'], ['WIS', '13', '+1', '+1'], ['CHA', '9', '-1', '-1']]),
    'Senses Darkvision 60 ft., Passive Perception 11',
    'Languages understands the languages you speak',
    'CR None (XP 0; PB equals your Proficiency Bonus)',
    30, 'TRAITS', 15,
    'Kindled Bond. Add your Proficiency Bonus to any ability',
    'check the finch makes.',
    30, 'ACTIONS', 15,
    'Cinder Peck. Melee Attack Roll: Bonus equals your spell',
    'attack modifier, reach 5 ft. Hit; 1d4 + 3 plus your Charisma',
    'modifier Fire damage.',
  ]);

  it('keeps armour class and hit points as printed where they are more than a number', () => {
    const { fields, flags } = readStatblock([column]);
    expect(flags).toEqual([]);
    expect(fields).toEqual({
      name: 'Ember Finch',
      size: 'Tiny',
      type: 'Elemental',
      alignment: 'Neutral',
      ac: '11 plus your Charisma modifier',
      initiative: 3,
      hp: '4 plus three times your Warden level (the finch has a number of Hit Dice [d6s] equal to your Warden level)',
      speed: '10 ft., Fly 50 ft.',
      senses: 'Darkvision 60 ft., Passive Perception 11',
      languages: 'understands the languages you speak',
      cr: 'None',
      stats: [6, 16, 12, 7, 13, 9],
      traits: [{ name: 'Kindled Bond', desc: 'Add your Proficiency Bonus to any ability check the finch makes.' }],
      actions: [{ name: 'Cinder Peck', desc: 'Melee Attack Roll: Bonus equals your spell attack modifier, reach 5 ft. Hit: 1d4 + 3 plus your Charisma modifier Fire damage.' }],
    });
  });
});
