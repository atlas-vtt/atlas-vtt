import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { FiveEFields } from '../../src/scan/scanTypes';
import { looked, PAGE, read } from './houndReading';
import { houndWith, readLookedAt, type HoundParts, type LineSpec, type LookAnswer } from './syntheticBox';

/**
 * The body of a statblock written by hand: its sections, headings and entries, and the text of an
 * entry, as the statblock reader reads them.
 */

describe('the text of an entry', () => {
  const action = (text: string): string | undefined => read({ body: [30, 'ACTIONS', 15, `Bite. ${text}`] }).fields.actions?.[0]?.desc;

  it.each([
    ['Hit: 27 (4dl 0 + 5) Piercing damage.', 'Hit: 27 (4d10 + 5) Piercing damage.'],
    ['It takes 52 (848 + 16) Fire damage.', 'It takes 52 (8d8 + 16) Fire damage.'],
    ['Hit: l4 (2d8 + 5) Slashing damage.', 'Hit: 14 (2d8 + 5) Slashing damage.'],
    ['Melee Attack Roll: +5, reach S ft. Hit: 7 (1d8+3) Piercing damage.', 'Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage.'],
    ['The target drops to O Hit Points.', 'The target drops to 0 Hit Points.'],
    ['Ranged Attack Roll: +4, range 20/60 ft; one creature.', 'Ranged Attack Roll: +4, range 20/60 ft.; one creature.'],
    ['Each creature within 30 ft , the hound’’s foes, is hit.', 'Each creature within 30 ft., the hound’s foes, is hit.'],
    ['It bites a creature ( the target ) , if any.', 'It bites a creature (the target), if any.'],
    ['Melee Attack Roll; +8, reach 5 ft. Hit; 15 (2d8 + 6) Slashing damage.', 'Melee Attack Roll: +8, reach 5 ft. Hit: 15 (2d8 + 6) Slashing damage.'],
    ['Failure; 22 (4d10) Fire damage. Success; Half damage.', 'Failure: 22 (4d10) Fire damage. Success: Half damage.'],
    ['Trigger; The hound is hit. Response; The hound adds 3 to its AC.', 'Trigger: The hound is hit. Response: The hound adds 3 to its AC.'],
    ['It fails on a success. After T minute, it succeeds.', 'It fails on a success. After 1 minute, it succeeds.'],
    ['The cloud lasts for l hour or until it ends.', 'The cloud lasts for 1 hour or until it ends.'],
    ['Melee Attack Roll: +5; reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage.', 'Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage.'],
    ['Melee Attack Roll: +12,-reach 10 ft.', 'Melee Attack Roll: +12, reach 10 ft.'],
    ['Ranged Attack Roll: +4 range 80/320 ft.', 'Ranged Attack Roll: +4, range 80/320 ft.'],
    ['It bites the’target.', 'It bites the target.'],
  ])('puts %j right as the text itself says it was printed', (text, printed) => {
    expect(action(text)).toBe(printed);
  });

  it.each([
    'It takes 17 (3d10) Fire damage.', 'It has 12 (Medium) cover.', 'It breathes (Recharge 5-6).', 'It strikes the target’s eyes.',
    'It acts on a hit; otherwise it misses.', 'I minute it was not seen.', 'Melee Attack Roll: +5, reach 5 ft.', 'Attack Roll: +5; the target falls.',
  ])('leaves %j as it was read', (text) => {
    expect(action(text)).toBe(text);
  });
});

describe('the body: sections and their entries', () => {
  /** Extra space above an entry, and above a heading, as the books set them. */
  const ENTRY = 20;
  const HEAD = 30;
  const body = (...lines: LineSpec[]): Partial<HoundParts> => ({ body: [HEAD, ...lines] });
  const entries = (reading: { fields: FiveEFields }): Partial<Record<string, { name: string; desc: string }[]>> => {
    const { traits, actions, bonus_actions, reactions, legendary_actions } = reading.fields;
    return Object.fromEntries(Object.entries({ traits, actions, bonus_actions, reactions, legendary_actions }).filter(([, value]) => value !== undefined));
  };

  it('gathers each entry’s lines under its section, a divided word whole again', () => {
    const reading = read(body(
      'TRAITS', 15, 'Amphibious. The hound can breathe', 'air and water.',
      HEAD, 'ACTIONS', 15, 'Multiattack. The hound makes two Bite at-', 'tacks.',
      ENTRY, 'Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6+2) Piercing damage.',
    ));
    expect(reading.flags).toEqual([]);
    expect(entries(reading)).toEqual({
      traits: [{ name: 'Amphibious', desc: 'The hound can breathe air and water.' }],
      actions: [{ name: 'Multiattack', desc: 'The hound makes two Bite attacks.' }, { name: 'Bite', desc: 'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.' }],
    });
  });

  it('takes entries without a heading for traits', () => {
    expect(entries(read(body('Flyby. The hound provokes no Opportunity Attacks.')))).toEqual({ traits: [{ name: 'Flyby', desc: 'The hound provokes no Opportunity Attacks.' }] });
  });

  it('keeps the text that introduces the legendary actions apart from them', () => {
    const { fields } = read(body(
      'LEGENDARY ACTIONS', 15, 'Legendary Action Uses: 3. Immediately after another creature’s turn, the hound can', 'expend a use to take one of the following actions.',
      ENTRY, 'Lash. The hound makes one Bite attack.',
    ));
    expect(fields.legendary_description).toBe('Legendary Action Uses: 3. Immediately after another creature’s turn, the hound can expend a use to take one of the following actions.');
    expect(fields.legendary_actions).toEqual([{ name: 'Lash', desc: 'The hound makes one Bite attack.' }]);
  });

  it('keeps the items of a list an entry announces inside that entry', () => {
    const { traits } = entries(read(body('Breath Weapon (Recharge 5-6). The hound uses one of the following:', ENTRY, 'Fire Breath. The hound exhales fire.', ENTRY, 'Sleep Breath. The hound exhales gas.')));
    expect(traits).toEqual([{ name: 'Breath Weapon (Recharge 5-6)', desc: 'The hound uses one of the following: Fire Breath. The hound exhales fire. Sleep Breath. The hound exhales gas.' }]);
  });

  it('puts each line of a spell list on a line of its own', () => {
    const { traits } = entries(read(body('Spellcasting. The hound casts: At Will: Light 1/Day Each: Fog Cloud')));
    expect(traits?.[0]?.desc).toBe('The hound casts:\nAt Will: Light\n1/Day Each: Fog Cloud');
  });

  it('takes no line close below an entry for a new one', () => {
    const { traits } = entries(read(body('Rampage. The hound moves up to half its Speed.', 'Bite. It makes one attack.')));
    expect(traits).toEqual([{ name: 'Rampage', desc: 'The hound moves up to half its Speed. Bite. It makes one attack.' }]);
  });

  it('takes no number and no word in small letters for an entry’s name', () => {
    expect(entries(read(body('Rampage. The hound moves.', ENTRY, '2d6 + 5. The hound bites.', ENTRY, 'the target has the Poisoned condition. While Poisoned.'))).traits).toEqual([
      { name: 'Rampage', desc: 'The hound moves. 2d6 + 5. The hound bites. the target has the Poisoned condition. While Poisoned.' },
    ]);
  });

  it('takes no name without a word in small letters, and no number, for an entry’s, where a line set apart begins like one', () => {
    expect(entries(read(body('Rampage. The hound makes a Wisdom saving throw against', ENTRY, 'DC 15. Each creature in the area is hit.', ENTRY, '2d6. The hound bites.'))).traits).toEqual([
      { name: 'Rampage', desc: 'The hound makes a Wisdom saving throw against DC 15. Each creature in the area is hit. 2d6. The hound bites.' },
    ]);
  });

  it('flags text that belongs to no entry', () => {
    const reading = read(body('ACTIONS', 15, 'makes two attacks with its claws and then'));
    expect({ entries: entries(reading), flags: reading.flags }).toEqual({ entries: {}, flags: ['stray:makes two attacks with its cla'] });
  });

  it('ends a list where an entry begins whose lines do not hang', () => {
    // the items of a list hang: their first line stands out to the left of the lines under it
    const { traits } = entries(read(body(
      'Howl (3/Day). The hound howls, with a different effect each time, in this order:',
      ENTRY, { text: 'First Howl. Wisdom Saving Throw: DC 12, each', indent: 10 }, { text: 'enemy within 30 feet.', indent: 40 },
      { text: 'Second Howl. The hound vanishes.', indent: 10 },
      ENTRY, { text: 'Bite. Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3)', indent: 10 }, { text: 'Piercing damage.', indent: 10 },
    )));
    expect(traits?.map((entry) => entry.name)).toEqual(['Howl (3/Day)', 'Bite']);
    expect(traits?.[0]?.desc).toMatch(/order: First Howl\. .* Second Howl\. The hound vanishes\.$/);
  });

  it('takes a name that fills its line for the start of an entry, where it is set apart', () => {
    const { actions } = entries(read(body('ACTIONS', 15, 'Claw. Melee Attack Roll: +5, reach 5 ft.', ENTRY, 'Hand Crossbow (Humanoid or Hybrid Form Only).', 'Ranged Attack Roll: +5, range 30/120 ft.')));
    expect(actions).toEqual([
      { name: 'Claw', desc: 'Melee Attack Roll: +5, reach 5 ft.' },
      { name: 'Hand Crossbow (Humanoid or Hybrid Form Only)', desc: 'Ranged Attack Roll: +5, range 30/120 ft.' },
    ]);
    // a short last line of a paragraph is none: it is not set apart, and no name
    expect(entries(read(body('ACTIONS', 15, 'Claw. Melee Attack Roll: +5, reach 5 ft. Hit: 7', 'Slashing Damage.', ENTRY, 'Piercing damage.'))).actions).toHaveLength(1);
  });

  it('leaves out a few characters neither reading stands behind', () => {
    const speck = entries(read(body('REACTIONS', 15, 'Ink Cloud (1/Day). Trigger: The hound takes damage.', { text: 'EN', confidence: 7 })));
    expect(speck.reactions).toEqual([{ name: 'Ink Cloud (1/Day)', desc: 'Trigger: The hound takes damage.' }]);
    const kept = entries(read(body('REACTIONS', 15, 'Ink Cloud (1/Day). Trigger: The hound takes damage to', { text: 'it.', confidence: 30, layer: 'it.' })));
    expect(kept.reactions?.[0]?.desc).toBe('Trigger: The hound takes damage to it.');
  });

  describe('a speck above an entry', () => {
    const lines = (speck: number): Partial<HoundParts> => body(
      'ACTIONS', 15, { text: 'Multiattack. The hound makes two Bite attacks.', indent: 12 },
      HEAD, { text: 'I', indent: speck, confidence: 31 },
      ENTRY, { text: 'Bite. Melee Attack Roll: +5, reach 5 ft.', indent: 12 }, { text: 'Hit: 7 (1d8 + 3) Piercing damage.', indent: 12 },
    );

    it('is no heading where it begins away from the column’s margin: the entries below stay in their section', () => {
      const reading = looked(lines(600), {});
      expect({ actions: entries(reading).actions?.map((entry) => entry.name), flags: reading.flags, asked: reading.asked }).toEqual({ actions: ['Multiattack', 'Bite'], flags: [], asked: [] });
    });

    it('is an unread heading where it begins at the margin, looked at again where it stands', () => {
      const reading = looked(lines(14), {});
      expect({ bonus: entries(reading).bonus_actions?.map((entry) => entry.name), flags: reading.flags, asked: reading.asked }).toEqual({ bonus: ['Bite'], flags: ['heading-inferred:bonus_actions'], asked: ['I'] });
    });
  });
});

describe('the headings of the body', () => {
  const HEAD = 30;
  const UNREAD = '~~ ~~~ ~~';
  const body = (...lines: LineSpec[]): Partial<HoundParts> => ({ body: [HEAD, ...lines] });
  const sections = (reading: { fields: FiveEFields }): string[] => (['traits', 'actions', 'bonus_actions', 'reactions', 'legendary_actions'] as const).filter((key) => reading.fields[key] !== undefined);
  const headingLooks = (look: string): LookAnswer => ({ kind }) => (kind === 'heading' ? look : '');

  it.each([['Tralts', 'traits'], ['Actions', 'actions'], ['Bonus Actions', 'bonus_actions'], ['Reactions', 'reactions'], ['Legendary Actlons', 'legendary_actions'], ['AcTIoNS ———', 'actions'], ['ACTIONS ab cd', 'actions']])('reads %j as the heading of %s', (heading, section) => {
    const reading = read(body(heading, 15, 'Lash. The hound makes one Bite attack.'));
    expect({ sections: sections(reading), flags: reading.flags }).toEqual({ sections: [section], flags: [] });
  });

  it('reads no line with a digit as a heading: it is a heading that could not be read', () => {
    const reading = read(body('TRA1TS', 15, 'Lash. The hound makes one Bite attack.'));
    expect({ sections: sections(reading), flags: reading.flags }).toEqual({ sections: ['actions'], flags: ['heading-inferred:actions'] });
  });

  it('takes no sentence for a heading', () => {
    expect(read(body('Bite. The hound bites.', 20, 'Actions. The hound makes three attacks.')).fields.traits?.map((entry) => entry.name)).toEqual(['Bite', 'Actions']);
  });

  it('tells an unread heading by what stands under it', () => {
    const reading = read(body('ACTIONS', 15, 'Bite. Melee Attack Roll: +5', HEAD, UNREAD, 15, 'Parry. Trigger: The hound is hit.', HEAD, UNREAD, 15, 'Legendary Action Uses: 3.', 20, 'Lash. The hound bites.'));
    expect({ sections: sections(reading), flags: reading.flags }).toEqual({ sections: ['actions', 'reactions', 'legendary_actions'], flags: ['heading-inferred:reactions', 'heading-inferred:legendary_actions'] });
  });

  it('takes the only unread heading of a statblock for its actions', () => {
    const reading = read(body('Pack Tactics. The hound has Advantage.', HEAD, UNREAD, 15, 'Bite. Melee Attack Roll: +4'));
    expect({ sections: sections(reading), flags: reading.flags }).toEqual({ sections: ['traits', 'actions'], flags: ['heading-inferred:actions'] });
  });

  it('takes an unread heading above the actions for the traits', () => {
    const reading = read(body(UNREAD, 15, 'Amphibious. The hound can breathe air and water.', HEAD, 'ACTIONS', 15, 'Multiattack. The hound makes two attacks.'));
    expect({ sections: sections(reading), flags: reading.flags }).toEqual({ sections: ['traits', 'actions'], flags: ['heading-inferred:traits'] });
  });

  it('leaves a heading unread that no section is left for, its entries in the section above', () => {
    const reading = read(body('LEGENDARY ACTIONS', 15, 'Legendary Action Uses: 3.', 20, 'Pounce. The hound leaps.', HEAD, UNREAD, 15, 'Lash. The hound makes one Bite attack.'));
    expect({ names: reading.fields.legendary_actions?.map((entry) => entry.name), flags: reading.flags }).toEqual({ names: ['Pounce', 'Lash'], flags: ['heading-unresolved'] });
  });

  it('marks a lost heading where an entry stands far below the text above it, and looks between the two', () => {
    const reading = looked(body('Pack Tactics. The hound has Advantage on attack rolls.', 80, 'Bite. Melee Attack Roll: +4'), {});
    expect({ sections: sections(reading), flags: reading.flags, asked: reading.asked }).toEqual({ sections: ['traits', 'actions'], flags: ['heading-inferred:actions'], asked: [''] });
    const { wanted } = readStatblock([houndWith(body('Pack Tactics. The hound has Advantage on attack rolls.', 80, 'Bite. Melee Attack Roll: +4'))], PAGE);
    const [between] = wanted;
    expect(between).toMatchObject({ kind: 'heading', x0: 100, x1: 1000 });
    expect((between?.y1 ?? 0) - (between?.y0 ?? 0)).toBe(100);
  });

  describe('settled by a second look at its place', () => {
    const unreadAfterActions = body('ACTIONS', 15, 'Bite. Melee Attack Roll: +4', HEAD, UNREAD, 15, 'Leap. The hound jumps.');
    const unreadAlone = body('Pack Tactics. The hound has Advantage.', HEAD, UNREAD, 15, 'Bite. Melee Attack Roll: +4');
    const settled = (parts: Partial<HoundParts>, look: string): { sections: string[]; flags: string[] } => {
      const reading = readLookedAt([houndWith(parts)], headingLooks(look), PAGE);
      return { sections: sections(reading), flags: reading.flags };
    };

    it.each([
      ['two pictures that read the section the order suggests', unreadAlone, 'ACTIONS\nActions', ['traits', 'actions']],
      ['two pictures that read another section than the order suggests', unreadAlone, 'BONUS ACTIONS\nBonus Actions', ['traits', 'bonus_actions']],
      ['one picture that reads the section the order suggests', unreadAlone, 'ACTIONS | a', ['traits', 'actions']],
      ['two of three pictures', unreadAfterActions, 'wrRAVTS\nREACTIONS\nREACTIONS |', ['actions', 'reactions']],
    ] as const)('makes the section known without a flag where it is %s', (_case, parts, look, expected) => {
      expect(settled(parts, look)).toEqual({ sections: expected, flags: [] });
    });

    it.each([
      ['one picture alone that reads another section', 'ACTIONS'],
      ['pictures that read different sections', 'ACTIONS\nBONUS ACTIONS'],
      ['pictures that read no heading', 'BN.\nB-_\nES'],
      ['a look that read nothing', ''],
    ])('leaves the section the order suggests and its flag where it is %s', (_case, look) => {
      expect(settled(unreadAfterActions, look)).toEqual({ sections: ['actions', 'bonus_actions'], flags: ['heading-inferred:bonus_actions'] });
    });
  });
});
