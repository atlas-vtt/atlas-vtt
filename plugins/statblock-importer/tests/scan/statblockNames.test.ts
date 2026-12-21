import { describe, expect, it } from 'vitest';
import type { ReadContext } from '../../src/scan/scanTypes';
import { houndWith, readLookedAt, type FixtureLine, type HoundParts } from './syntheticBox';

/**
 * The name of a statblock written by hand, held to the page, the book, the layer and second looks
 * as the statblock reader holds it.
 */

describe('the name', () => {
  /** A statblock whose own text speaks of the words of `lore` and of nothing a name holds besides. */
  const named = (name: string | FixtureLine, lore?: string): Partial<HoundParts> => ({
    name: [typeof name === 'string' ? { text: name, confidence: 40 } : name],
    body: [30, 'ACTIONS', 15, 'Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.', ...(lore ? [20, `Lore. ${lore}`] : [])],
  });
  const counts = (entries: Readonly<Record<string, number>>): Map<string, number> => new Map(Object.entries(entries));
  /** The name read, whether it is flagged as unverified, and the second looks the reading wants at its line. */
  const settled = (parts: Partial<HoundParts>, context: ReadContext, looks: Partial<Record<'name' | 'raw', string>> = {}): { name: unknown; sure: boolean; looks: string[] } => {
    const reading = readLookedAt([houndWith(parts)], ({ kind }) => (kind === 'name' || kind === 'raw' ? looks[kind] ?? '' : ''), context);
    return { name: reading.fields.name, sure: !reading.flags.includes('name-unverified'), looks: reading.asked.flatMap((asked) => (asked.kind ? [asked.kind] : [])) };
  };

  it('takes a word the recogniser was sure of as it reads, and flags one it was not sure of that is found nowhere', () => {
    expect(settled(named({ text: 'ANIMATED ARM0R', confidence: 92 }), {})).toMatchObject({ name: 'Animated Arm0r', sure: true });
    expect(settled(named({ text: 'GRAZZLEFAX', confidence: 95 }), { pageWords: counts({ bold: 3 }) })).toMatchObject({ name: 'Grazzlefax', sure: true });
    expect(settled(named('GRAZZLEFAX THE BOLD'), { pageWords: counts({ the: 9, bold: 3 }) })).toMatchObject({ name: 'Grazzlefax the Bold', sure: false });
  });

  it.each([
    ['the layer’s word where the page spells it', { text: 'ABOLETII', layer: 'ABOLETH', confidence: 40 }, undefined, { pageWords: counts({ aboleth: 5 }) }, 'Aboleth'],
    ['a word put right from the statblock’s own text, the ornament after the name dropped', 'YOUNG RED DRAG0N xx', 'The young red dragon guards the dragon nest of another dragon.', {}, 'Young Red Dragon'],
    ['words of the book’s statblocks, the ornament dropped', 'GOBLIN BOSS ~', undefined, { bookWords: counts({ goblin: 9, boss: 2 }) }, 'Goblin Boss'],
    ['the layer’s cleanly set word for one of ours that is not', { text: 'PixiIE', layer: 'PIXIE', confidence: 40 }, undefined, { pageWords: counts({ sprite: 2 }) }, 'Pixie'],
    ['the layer’s word where both are words and the page speaks of it more', { text: 'BLOCK BEAR', layer: 'BLACK BEAR', confidence: 40 }, 'The bear growls at a bear and a bear.', { pageWords: counts({ black: 4, block: 2, bear: 6 }) }, 'Black Bear'],
    ['ours where both are words and the recogniser was sure of ours', { text: 'BLOCK BEAR', layer: 'BLACK BEAR', confidence: 95 }, 'The bear growls at a bear and a bear.', { pageWords: counts({ black: 4, block: 2, bear: 6 }) }, 'Block Bear'],
    ['the layer’s word found by its letters where the readings have not as many words', { text: 'GoLp HOUND', layer: 'GOLD HOUND 0', confidence: 49 }, 'The hound sees a hound and a hound.', { pageWords: counts({ gold: 6, hound: 4 }), bookWords: counts({ golp: 3, hound: 9 }) }, 'Gold Hound'],
    ['the layer’s name without what follows it in ours that is seen nowhere', { text: 'GOLD HOUND meee', layer: 'GOLD HOUND', confidence: 40 }, 'The hound sees a hound and a hound.', { pageWords: counts({ gold: 6, hound: 4 }) }, 'Gold Hound'],
    ['ours where its word beyond the layer’s name is seen in plain text', { text: 'GOLD HOUND ELDER', layer: 'GOLD HOUND', confidence: 40 }, 'The hound sees a hound and a hound, and an elder of elder blood.', { pageWords: counts({ gold: 6, hound: 4 }) }, 'Gold Hound Elder'],
    ['the layer’s whole name where ours does not hold and every word of it is seen', { text: 'XQZV WOLF', layer: 'DIRE WOLF', confidence: 40 }, undefined, { pageWords: counts({ dire: 3, wolf: 4 }) }, 'Dire Wolf'],
  ] as const)('reads %s', (_case, name, lore, context, expected) => {
    expect(settled(named(name, lore), context)).toMatchObject({ name: expected, sure: true });
  });

  it.each([
    ['O’', 'MARA O’HOUND', 'Mara O’Hound'],
    ['an elided de', 'MARA D’HOUND', 'Mara d’Hound'],
    ['a possessive', 'HOUND’S HEAD', 'Hound’s Head'],
    ['a letter an apostrophe cuts short inside a hyphenated name', 'JACK-O’-THE-MARSH', 'Jack-o’-The-Marsh'],
  ])('writes the name after %s as names are written', (_case, name, expected) => {
    expect(settled(named({ text: name, confidence: 95 }), {}).name).toBe(expected);
  });

  describe('held to second looks at its line', () => {
    const page = { pageWords: counts({ marsh: 3, hound: 4, hounds: 2 }) };

    it('asks for no look where every word stands in plain text as read, small words aside', () => {
      expect(settled(named('HOUND OF THE MARSH'), page)).toEqual({ name: 'Hound of the Marsh', sure: true, looks: [] });
    });

    it.each([
      ['a word taken on the recogniser’s confidence', { text: 'MARSHHOUND', confidence: 95 }, {}, 'Marshhound'],
      ['a word put right from the page', 'MARSH H0UND', {}, 'Marsh Hound'],
      ['a word only the book’s statblocks have', 'APULT MARSH HOUND', { bookWords: counts({ apult: 6 }) }, 'Apult Marsh Hound'],
    ] as const)('asks for a look at the name where it holds %s', (_case, name, more, expected) => {
      expect(settled(named(name), { ...page, ...more })).toEqual({ name: expected, sure: true, looks: ['name'] });
    });

    it.each([
      ['whose every word stands in plain text over ours the recogniser was only sure of', { text: 'MARSHHOUND', confidence: 95 }, 'MARSH HOUND\nMARSH HOUND'],
      ['of one picture where the page’s spelling bears it out', 'Marss Hawg', 'MARSH H0UND\nMARSH HOUND\nMarsh HoOuND'],
      ['without the specks at the ends of a picture', 'Marss Hawg', 'VARSH HOUND\nMARSH HOUND (1\n| MarsH HounD 4'],
    ] as const)('takes a look’s reading %s', (_case, name, look) => {
      expect(settled(named(name), page, { name: look })).toMatchObject({ name: 'Marsh Hound', sure: true });
    });

    it('holds a look’s reading to the layer as it holds ours', () => {
      const context = { pageWords: counts({ adult: 9, hound: 4 }), bookWords: counts({ apult: 6 }) };
      expect(settled(named({ text: 'ApuLT HOUND', layer: 'ADULT HOUND', confidence: 59 }, 'The hound sees a hound.'), context, { name: 'ApuLT HOUND\nApuLT HOUND' })).toMatchObject({ name: 'Adult Hound', sure: true });
    });

    it('keeps a note in brackets', () => {
      expect(settled(named('GRAZZLEFAK (TYPE 3)'), page, { name: 'GRAZZLEFAX (TYPE 3)\nGRAZZLEFAX (TYPE 3)' })).toMatchObject({ name: 'Grazzlefax (Type 3)', sure: true });
    });

    it('keeps our own sure reading where no look is borne out, and asks the picture as scanned no more', () => {
      expect(settled(named({ text: 'GRAZZLEFAX', confidence: 95 }), page, { name: 'GRAZZLEFAK\nGRAZZLEFAK', raw: 'GRAZZLEFAX' })).toEqual({ name: 'Grazzlefax', sure: true, looks: ['name'] });
    });

    it('takes as sure a name two pictures read alike where ours is not sure and nothing is sighted', () => {
      expect(settled(named('GRAZZLEFAK'), page, { name: 'GRAZZLEFAX\nGrazzlefax' })).toMatchObject({ name: 'Grazzlefax', sure: true });
    });

    it('asks the picture as scanned where the cleaned one settles nothing, and counts their pictures together', () => {
      expect(settled(named('GRAZZLEFAK'), page, { name: 'GRAZZLEFAX\nGRAZZLEFAK\nCRAZZLEFAX', raw: 'GRAZZLEFAX\nGRAZZIEFAX' })).toEqual({ name: 'Grazzlefax', sure: true, looks: ['name', 'raw'] });
    });

    it('leaves the name unsure where no two pictures agree', () => {
      expect(settled(named('GRAZZLEFAK'), page, { name: 'GRAZZLEFAX\nGRAZZLEFAK\nCRAZZLEFAX' })).toMatchObject({ name: 'Grazzlefak', sure: false });
    });
  });

  describe('held to a closed list of known names', () => {
    const knownNames = new Map([['gnat', 'Gnat'], ['goat', 'Goat'], ['bogimp', 'Bog Imp']]);
    /** "gnar" stands twice on the pages around, as another statblock's word may. */
    const around = { pageWords: counts({ gnar: 2, gnaw: 2 }), knownNames };

    it('takes a known name one picture reads for a name near it that the pages around spell', () => {
      expect(settled(named('GNAR'), { pageWords: around.pageWords })).toEqual({ name: 'Gnar', sure: true, looks: [] });
      expect(settled(named('GNAR'), around, { name: 'GNAT\nGNAT' })).toEqual({ name: 'Gnat', sure: true, looks: ['name'] });
    });

    it('takes a known name of one picture over our sure reading and over a reading of more pictures', () => {
      expect(settled(named({ text: 'BOG IMR', confidence: 95 }), { knownNames }, { name: 'BOG IMR\nBog Imp\nBOG IMR' })).toEqual({ name: 'Bog Imp', sure: true, looks: ['name'] });
    });

    it('keeps a name near a known one where no picture reads the known name', () => {
      expect(settled(named('GNAW'), around, { name: 'GNAW\nGNAW' })).toEqual({ name: 'Gnaw', sure: true, looks: ['name'] });
      expect(settled(named('GNAR'), around)).toEqual({ name: 'Gnar', sure: true, looks: ['name'] });
    });

    it('asks no look at a name near a known one that its own body spells', () => {
      expect(settled(named('GNAR', 'The gnar hums.'), around, { name: 'GNAT\nGNAT' })).toEqual({ name: 'Gnar', sure: true, looks: [] });
    });

    it('never trades a known name for another one picture reads', () => {
      expect(settled(named({ text: 'GNAT', confidence: 95 }), { knownNames }, { name: 'GOAT' })).toMatchObject({ name: 'Gnat', sure: true });
    });
  });
});
