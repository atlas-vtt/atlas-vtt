import type { Run } from './inventedStatblocks';

/**
 * The traps the reviews set the reading and the learners, printed in an invented book that holds them. Every statblock
 * of the layout's own kind but a few prints a Ward line, a label the template does not know whose value is the damage
 * it resists (read only once a fix teaches it), and an Affinity line, an unknown label whose value is shaped as an
 * Immunities value is; Immunities are printed with a colon after the label. The first five statblocks of that kind each
 * hold one trap more: a Senses value wrapping onto a line that opens with a field's word in the labels' bold; a first
 * trait named by a field's word with a parenthesis after it ("Gear (1/Day)", "Vulnerabilities (Recharge 5-6)"); a
 * trait holding a table whose rows open with a field's word; a field's word set bold inside a Senses value. The second
 * kind prints Challenge and Threat where the layout prints CR: the rules read Challenge into the rating, the book means
 * Threat, and the first statblock of that kind prints one number under both. It prints its hit points as some systems
 * do, the dice first and a number in brackets after them: their average in every other statblock, which the reading
 * takes, and a number that is no average in the rest, which only a fix can teach. In either kind one statblock prints its
 * hit points with a note, more in its lair, which the reading keeps as printed.
 */

const WARDS = ['Cold', 'Acid', 'Thunder', 'Lightning', 'Radiant'];
const AFFINITIES = ['Shadow', 'Light', 'Mist'];
/** How far right of a line's start a table's second cell stands. */
const CELL = 80;

export interface Entry {
  readonly name: string;
  readonly desc: string;
}

export interface KindATraps {
  /** The Senses line's runs after its label and the value they print, where a trap sits in it. */
  readonly senses?: readonly Run[];
  readonly sensesValue?: string;
  /** Lines after Languages. */
  readonly stats: readonly (readonly Run[])[];
  /** The first traits, as printed and as their truth. */
  readonly traitLines: readonly (readonly Run[])[];
  readonly traits: readonly Entry[];
  /** The hit points with a note, where a trap sits in them. */
  readonly hp?: string;
}

/** Hit points with a note on them, kept as printed. */
const inLair = (hp: number): string => `${hp} (${hp + 5} in its lair)`;

function trappedTrait(at: number): { readonly lines: Run[][]; readonly entry: Entry } | null {
  if (at === 1) return { lines: [[{ text: 'Gear', label: true }, { text: '(1/Day). It conjures an iron lantern.' }]], entry: { name: 'Gear (1/Day)', desc: 'It conjures an iron lantern.' } };
  if (at === 2) return { lines: [[{ text: 'Vulnerabilities', label: true }, { text: '(Recharge 5-6). Bright sun weakens its shell.' }]], entry: { name: 'Vulnerabilities (Recharge 5-6)', desc: 'Bright sun weakens its shell.' } };
  if (at !== 3) return null;
  return {
    lines: [
      [{ text: 'Lantern Gifts.', label: true }, { text: 'Roll when it dies:' }],
      [{ text: 'Gear', label: true }, { text: '1d4 silver coins and a rusty pin', cell: CELL }],
      [{ text: 'Vulnerabilities', label: true }, { text: 'radiant, for an hour', cell: CELL }],
    ],
    entry: { name: 'Lantern Gifts', desc: 'Roll when it dies: Gear 1d4 silver coins and a rusty pin Vulnerabilities radiant, for an hour' },
  };
}

function trappedSenses(at: number): Pick<KindATraps, 'senses' | 'sensesValue'> {
  const passive = `Passive Perception ${10 + at}`;
  if (at === 0) {
    const first = `Darkvision ${30 + 5 * at} ft., tremorsense 30 ft.,`;
    return { senses: [{ text: first }, { text: 'Resistances', label: true, wraps: true }, { text: `bypassed in moonlight; ${passive}` }], sensesValue: `${first} Resistances bypassed in moonlight; ${passive}` };
  }
  if (at === 4) {
    const first = `Darkvision ${30 + 5 * at} ft.,`;
    return { senses: [{ text: first }, { text: 'Resistances', label: true }, { text: `ignored by it; ${passive}` }], sensesValue: `${first} Resistances ignored by it; ${passive}` };
  }
  return {};
}

export function kindATraps(at: number): KindATraps {
  const trait = trappedTrait(at);
  const ward: Run[][] = at % 4 === 2 ? [] : [[{ text: 'Ward', label: true }, { text: WARDS[at % WARDS.length] ?? 'Cold', key: 'damage_resistances' }]];
  const affinity: Run[][] = at % 4 === 1 ? [] : [[{ text: 'Affinity', label: true }, { text: AFFINITIES[at % AFFINITIES.length] ?? 'Mist' }]];
  return { ...trappedSenses(at), stats: [...ward, ...affinity], traitLines: trait?.lines ?? [], traits: trait ? [trait.entry] : [], ...(at === 5 ? { hp: inLair(7 + at) } : {}) };
}

/** The second kind's hit points, the dice before them: the average the dice roll, or three more in every other statblock; one in four with a note and no dice. */
export function diceFirstHitPoints(at: number): { readonly runs: readonly Run[]; readonly hp: number | string; readonly dice?: string } {
  const dice = `${3 + at}d8`;
  const hp = Math.floor((3 + at) * 4.5) + (at % 2 === 0 ? 0 : 3);
  if (at % 4 === 2) return { runs: [{ text: inLair(hp) }], hp: inLair(hp) };
  return { runs: [{ text: `${dice} (${hp})`, parts: [{ key: 'hit_dice', text: dice }, { key: 'hp', text: `${hp}` }] }], hp, dice };
}

/** The second kind's rating printed under Challenge, which the rules take for it, and under Threat, which the book means; the first prints one number under both. */
export function kindBTraps(at: number): { readonly lines: readonly (readonly Run[])[]; readonly value: string } {
  const threat = `${(at % 4) + 1}`;
  const challenge = at === 0 ? threat : `${(at % 4) + 5}`;
  return { lines: [[{ text: 'Challenge', label: true }, { text: challenge }], [{ text: 'Threat', label: true }, { text: threat, key: 'cr' }]], value: threat };
}
