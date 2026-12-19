import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { LAYOUT_D } from '../../src/profiles/builtIn/layout-d';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { createTextReader } from '../../src/scanJob/text/textReader';
import { FIVE_E_PROFILE, fiveEBook, layoutDBook, textPages, type MoreLines } from './textBooks';

/**
 * The labels a known layout prints in its field order, which the reading takes as labels where the book prints them too
 * seldom to learn them and they stand where a stat line can (`segmentLine`), only from a layout that comes
 * with the importer, only where they name a field and open a line, never in a layout whose labels stand beside
 * numbers, never at a span ending in a full stop or before one beginning with it, and never as a reason to doubt a
 * value. Every book here is invented.
 */

const FIVE_E = 'builtin:5e-2024-monster';

/** The 2024 layout in the invented book's fonts, as a profile that comes with the importer. */
const SHIPPED: ReadingProfile = { ...FIVE_E_PROFILE, id: 'builtin:fenwick-layout' };
/** The same layout taught from the book's boxes. */
const TAUGHT: ReadingProfile = { ...FIVE_E_PROFILE, id: 'taught-layout' };
/** The same layout as a profile of the vault, which never adds field-order labels: the reading as before they were added. */
const OWN: ReadingProfile = FIVE_E_PROFILE;
const LAYOUT_D_OWN: ReadingProfile = { ...LAYOUT_D, id: 'paradigm-layout-a1b2c3' };

async function read(bytes: Uint8Array, profile: ReadingProfile, into: readonly string[] | null = [FIVE_E]): Promise<readonly ReadStatblock[]> {
  const reader = createTextReader({ templates: () => Promise.resolve(templatesFrom([])), profiles: () => Promise.resolve([profile]) });
  const outcome = await reader.read((await textPages(bytes)).pages, new AbortController().signal, { onPage: () => undefined }, into);
  if (!outcome) throw new Error('Nothing was read.');
  return outcome.statblocks;
}

const skillsAndGear = (statblocks: readonly ReadStatblock[]): unknown[] => statblocks.slice(0, 4).map((statblock) => [statblock.fields.skillsaves, statblock.fields.gear ?? null]);

/**
 * Statblocks 5 to 7 of the short excerpt, which have no Gear: a trait named like a field, a word of the field order
 * that names no field, set in label ink, and a trait named like a field whose full stop begins the text after it.
 * Statblock 5's Senses hold a field's word before a number, statblock 8's a field's word in label ink (`SENSES`).
 */
const MORE: MoreLines = (at) => [
  ...(at === 5 ? [{ label: 'Immunities.', text: 'While asleep, it ignores cold drafts.' }] : []),
  ...(at === 6 ? [{ label: 'XP', text: 'counts double in its home waters.' }] : []),
  ...(at === 7 ? [{ label: 'Immunities', text: '. While it sheds, nothing harms it.' }] : []),
];

const SENSES = (at: number): string | { readonly text: string; readonly then: { readonly label: string; readonly text: string } } => {
  if (at === 5) return 'Darkvision 55 ft.; resistances 2 miles off';
  if (at === 8) return { text: 'Darkvision 70 ft.,', then: { label: 'Resistances', text: 'ignored by it' } };
  return `Darkvision ${30 + 5 * at} ft.; Passive Perception ${10 + at}`;
};

/** Ten statblocks on two pages, the first three armed, all on the first page: the excerpt of a book. */
async function excerpt(): Promise<Uint8Array> {
  const { bytes, drawn } = await fiveEBook(3, 10, MORE, SENSES);
  expect([new Set(drawn.map((statblock) => statblock.page)).size, new Set(drawn.slice(0, 3).map((statblock) => statblock.page)).size]).toEqual([2, 1]);
  return bytes;
}

describe('the labels a known layout prints in its field order', () => {
  it('end the value before them in an excerpt too short to learn them, where they name a field: Skills and Gear on one page', async () => {
    const statblocks = await read(await excerpt(), SHIPPED);
    expect(skillsAndGear(statblocks)).toEqual([
      [{ Stealth: 3 }, 'Reed Spear, Net (1)'],
      [{ Stealth: 4 }, 'Reed Spear, Net (2)'],
      [{ Stealth: 5 }, 'Reed Spear, Net (3)'],
      [{ Stealth: 6 }, null],
    ]);
  });

  it('take no trait named like a field out of the traits, add no word that names no field and split no value at a field\'s word inside it, in that excerpt', async () => {
    const bytes = await excerpt();
    const [shipped, own] = await Promise.all([read(bytes, SHIPPED), read(bytes, OWN)]);
    expect(shipped.slice(3)).toEqual(own.slice(3));
    expect([shipped[5]?.fields.damage_immunities ?? null, shipped[5]?.fields.traits]).toEqual([null, expect.arrayContaining([{ name: 'Immunities', desc: 'While asleep, it ignores cold drafts.' }])]);
    expect([shipped[7]?.fields.damage_immunities ?? null, shipped[8]?.fields.damage_resistances ?? null]).toEqual([null, null]);
  });

  it('come into a full book for a label it prints too seldom to learn: the armed ones read their Gear, all else as without them', async () => {
    const { bytes, drawn } = await fiveEBook(3);
    expect(new Set(drawn.map((statblock) => statblock.page)).size).toBeGreaterThan(2);
    const [shipped, own] = await Promise.all([read(bytes, SHIPPED), read(bytes, OWN)]);
    expect(skillsAndGear(own).slice(0, 1)).toEqual([['Stealth +3 Gear Reed Spear, Net (1)', null]]);
    expect(skillsAndGear(shipped)).toEqual([
      [{ Stealth: 3 }, 'Reed Spear, Net (1)'],
      [{ Stealth: 4 }, 'Reed Spear, Net (2)'],
      [{ Stealth: 5 }, 'Reed Spear, Net (3)'],
      [{ Stealth: 6 }, null],
    ]);
    expect(JSON.stringify(shipped.slice(3))).toBe(JSON.stringify(own.slice(3)));
  });

  it('come from no layout taught from a book\'s boxes: the excerpt reads as without them', async () => {
    const bytes = await excerpt();
    const [taught, own] = await Promise.all([read(bytes, TAUGHT), read(bytes, OWN)]);
    expect(JSON.stringify(taught)).toBe(JSON.stringify(own));
    expect(skillsAndGear(taught).slice(0, 1)).toEqual([['Stealth +3 Gear Reed Spear, Net (1)', null]]);
  });

  it('change nothing in a layout whose labels stand beside numbers, where a line of prose opens with one in label ink', async () => {
    // Armor printed by three of twenty, too seldom to be learned as a label beside its number.
    const { bytes, drawn } = await layoutDBook(20, (at) => (at === 5 ? [{ label: 'Armor:', text: 'Its shell hardens in salt water.' }] : []), 3);
    expect(new Set(drawn.map((statblock) => statblock.page)).size).toBe(2);
    const [shipped, own] = await Promise.all([read(bytes, LAYOUT_D, null), read(bytes, LAYOUT_D_OWN, null)]);
    expect(JSON.stringify(shipped)).toBe(JSON.stringify(own));
    expect([shipped[5]?.fields.armor ?? null, shipped[5]?.fields.abilities]).toEqual([null, [{ name: 'Armor', desc: 'Its shell hardens in salt water.' }]]);
  });
});
