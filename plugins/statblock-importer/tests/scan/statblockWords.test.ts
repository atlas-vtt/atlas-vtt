import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { ReadContext, Rect } from '../../src/scan/scanTypes';
import { PAGE, read } from './houndReading';
import { abilityRow, houndWith, INTELLECT_ROW, readAt, readLookedAt, STRENGTH_ROW, TABLE_HEADING, type FixtureLine, type HoundParts, type LineSpec } from './syntheticBox';

/**
 * The words of running text in a statblock written by hand, held to the layer, the book and second
 * looks as the statblock reader holds them.
 */

describe('the words of running text, held to the layer, the book and second looks', () => {
  const counts = (entries: Readonly<Record<string, number>>): Map<string, number> => new Map(Object.entries(entries));
  const book = (ours: Readonly<Record<string, number>>, layer: Readonly<Record<string, number>>): ReadContext => ({ ...PAGE, bothReadings: { ours: counts(ours), layer: counts(layer) } });
  /** An entry whose first line is `text` as we read it and `layer` as the layer has it, and the lines after it. */
  const lore = (text: string, layer: string, more: Omit<FixtureLine, 'text' | 'layer'> = {}, after: readonly LineSpec[] = []): Partial<HoundParts> => ({
    body: [30, 'TRAITS', 15, { text: `Lore. ${text}`, layer: `Lore. ${layer}`, ...more }, ...after],
  });
  /** The entry's text once read, with second looks at the line reading `look` where given (one picture a line). */
  const voted = (parts: Partial<HoundParts>, context: ReadContext = PAGE, look?: string): string | undefined => {
    const reading = look === undefined ? readStatblock([houndWith(parts)], context) : readLookedAt([houndWith(parts)], ({ kind }) => (kind === 'line' ? look : ''), context);
    return reading.fields.traits?.[0]?.desc;
  };
  const wanted = (parts: Partial<HoundParts>, context: ReadContext = PAGE): readonly unknown[] => readStatblock([houndWith(parts)], context).wanted.filter((place) => place.kind === 'line');

  describe('a word of ours against the layer’s word', () => {
    const line = lore('The warden casts Ceas once.', 'The warden casts Geas once.');

    it('gives way where the layer never has ours anywhere and we read the layer’s elsewhere ourselves', () => {
      expect(voted(line, book({ ceas: 1, geas: 3 }, { geas: 4 }))).toBe('The warden casts Geas once.');
    });

    it('stays where both are words of the book, and where nothing is known of the book', () => {
      expect(voted(line, book({ ceas: 2, geas: 3 }, { ceas: 2, geas: 4 }))).toBe('The warden casts Ceas once.');
      expect(voted(line)).toBe('The warden casts Ceas once.');
    });

    it('stays where the layer’s word is one we never read and ours one the layer has', () => {
      expect(voted(lore('It casts Melf’s Arrow.', 'It casts Mef’s Arrow.'), book({ melfs: 4 }, { melfs: 2, mefs: 4 }))).toBe('It casts Melf’s Arrow.');
    });

    it('gives way, where both are words of the book, to a second look that reads the layer’s word more often than ours', () => {
      const both = book({ ceas: 2, geas: 3 }, { ceas: 2, geas: 4 });
      expect(voted(line, both, 'warden casts Geas once.\nwarden casts Geas once.')).toBe('The warden casts Geas once.');
      expect(voted(line, both, 'warden casts Ceas once.\nwarden casts Geas once.')).toBe('The warden casts Ceas once.');
      expect(voted(line, PAGE, 'warden casts Geas once.\nwarden casts Geas once.')).toBe('The warden casts Geas once.');
    });

    it('is not held by a second look that reads ours again where the book has settled it: the look is the same recogniser', () => {
      expect(voted(line, book({ ceas: 1, geas: 3 }, { geas: 4 }), 'warden casts Ceas once.\nwarden casts Ceas once.')).toBe('The warden casts Geas once.');
    });

    it('keeps our marks around the layer’s letters', () => {
      expect(voted(lore('Thoughts, (lllusion, Light.', 'Thoughts, (Illusion Light.'), book({ illusion: 9 }, { illusion: 9 }))).toBe('Thoughts, (Illusion, Light.');
    });

    it('is not replaced by a word far from it, by a number, or by a word with specks in it', () => {
      const known = book({ traits: 9, hound: 9 }, { traits: 9, hound: 9 });
      expect(voted(lore('It RAGS.', 'It TRAITS.'), known)).toBe('It RAGS.');
      expect(voted(lore('It has reach l0 ft.', 'It has reach 10 ft.'), known)).toBe('It has reach l0 ft.');
      expect(voted(lore('The hcund bites.', 'The ho~und bites.'), known)).toBe('The hcund bites.');
    });

    it('skips a speck the layer has beside its word', () => {
      expect(voted(lore('The Spelicasting warden.', 'The . Spellcasting warden.'), book({ spellcasting: 9 }, { spellcasting: 9 }))).toBe('The Spellcasting warden.');
    });
  });

  describe('an apostrophe the layer has and we do not', () => {
    const line = lore('It enters the wardens space. Failure: none.', 'It enters the warden’s space. Failure: none.');

    it('is taken where more pictures of a second look read it than read ours', () => {
      expect(voted(line, PAGE, 'enters the warden’s space. Failure:\nenters the warden’s space. Failure:')).toBe('It enters the warden\'s space. Failure: none.');
    });

    it('is not taken without a look, on the pictures’ tie, or where the layer set it into the middle of a word', () => {
      expect(voted(line)).toBe('It enters the wardens space. Failure: none.');
      expect(voted(line, PAGE, 'enters the warden’s space. Failure:\nenters the wardens space. Failure:')).toBe('It enters the wardens space. Failure: none.');
      expect(voted(lore('It sees the target here.', 'It sees the ta’rget here.'), PAGE, 'sees the ta’rget here.\nsees the ta’rget here.')).toBe('It sees the target here.');
    });

    it('asks for a look at the word with two words to either side', () => {
      const [place] = wanted(line);
      const part = houndWith(line);
      expect(readAt([part], place as Rect)).toBe('enters the wardens space. Failure:');
    });
  });

  describe('what no statblock is printed with', () => {
    it('goes where the layer reads the same letters without it', () => {
      expect(voted(lore('Bond. \\While the warden waits.', 'Bond. While the warden waits.'))).toBe('Bond. While the warden waits.');
      expect(voted(lore('It can Prowl! (Marsh Form Only).', 'It can Prowl (Marsh Form Only).'))).toBe('It can Prowl (Marsh Form Only).');
    });

    it('stays where two pictures of a second look read it too', () => {
      expect(voted(lore('It can Prowl! (Marsh Form Only).', 'It can Prowl (Marsh Form Only).'), PAGE, 'can Prowl! (Marsh Form\ncan Prowl! (Marsh Form')).toBe('It can Prowl! (Marsh Form Only).');
    });

    it('gives way to what two pictures read in its place where the layer has no clean word', () => {
      const roll = lore('Roll: +4, réach 5 ft.', 'Roll: +4, r~~ach 5 ft.');
      expect(voted(roll, PAGE, 'Roll: +4, réach 5 ft.\nRoll: +4, reach 5 ft.\nRoll: +4, reach 5 ft.')).toBe('Roll: +4, reach 5 ft.');
      expect(voted(roll)).toBe('Roll: +4, réach 5 ft.');
      // one picture is enough where it reads a word at home in the book that the odd character alone keeps ours from being
      const once = 'Roll: +4, réach 5 ft.\nRoll: +4, réach 5 ft. |\nRoll: +4, reach 5 ft.';
      expect(voted(roll, book({ reach: 500 }, { reach: 500 }), once)).toBe('Roll: +4, reach 5 ft.');
      expect(voted(roll, PAGE, once)).toBe('Roll: +4, réach 5 ft.');
      expect(voted(lore('It deals (2d®) Piercing damage.', 'It deals (2d8) Piercing damage.'), PAGE, 'deals (2d8) Piercing damage.\ndeals (2d8) Piercing damage.')).toBe('It deals (2d8) Piercing damage.');
    });
  });

  describe('one word of ours that the layer has as two', () => {
    const line = lore('It moves up to halfits Speed, and bites.', 'It moves up to half its Speed, and bites.');
    const known = book({ halfits: 1, half: 9, its: 40 }, { half: 9, its: 40 });

    it('is taken apart where the book knows the two and not the one, whatever a second look reads', () => {
      expect(voted(line, known)).toBe('It moves up to half its Speed, and bites.');
      expect(voted(line, known, 'up to halfits Speed, and\nup to halfits Speed, and')).toBe('It moves up to half its Speed, and bites.');
      // a slip made alike a few times in the book is still no word of it
      expect(voted(line, book({ halfits: 3, half: 9, its: 40 }, { half: 9, its: 40 }))).toBe('It moves up to half its Speed, and bites.');
    });

    it('is taken apart where nothing is known of the book and more pictures read the two than the one', () => {
      expect(voted(line, PAGE, 'up to half its Speed, and\nup to half its Speed, and')).toBe('It moves up to half its Speed, and bites.');
      expect(voted(line, PAGE, 'up to halfits Speed, and\nup to half its Speed, and')).toBe('It moves up to halfits Speed, and bites.');
      expect(voted(line)).toBe('It moves up to halfits Speed, and bites.');
    });

    it('stays one where the book knows the word, or does not know the two', () => {
      expect(voted(lore('It takes Fire damage.', 'It takes Fi re damage.'), book({ fire: 30, fi: 2, re: 2 }, { fire: 30, fi: 25, re: 149 }), 'takes Fire damage.\ntakes Fire damage.')).toBe('It takes Fire damage.');
      expect(voted(lore('It meets a foregone end.', 'It meets a fore gone end.'), book({ foregone: 1, gone: 5 }, { gone: 5 }))).toBe('It meets a foregone end.');
    });

    it('is taken apart too where the layer has a hyphen at the place the two part', () => {
      expect(voted(lore('Each creature inthe destination space.', 'Each creature in-the destination space.'), book({ inthe: 1, in: 90, the: 900 }, { inthe: 1, in: 90, the: 900 }))).toBe('Each creature in the destination space.');
    });
  });

  describe('marks and signs', () => {
    it('takes the layer’s full stop for our comma where a picture reads it so', () => {
      const line = lore('Difficult Terrain, It takes 5 more.', 'Difficult Terrain . It takes 5 more.');
      expect(voted(line, PAGE, 'Difficult Terrain. It takes\nDifficult Terrain. It takes')).toBe('Difficult Terrain. It takes 5 more.');
      expect(voted(line)).toBe('Difficult Terrain, It takes 5 more.');
    });

    it('gives a number the minus the layer has before it, where a picture reads it', () => {
      const line = lore('It takes a 1 penalty to hit.', 'It takes a -l penalty to hit.');
      expect(voted(line, PAGE, 'takes a -1 penalty to\ntakes a -1 penalty to')).toBe('It takes a -1 penalty to hit.');
      expect(voted(line)).toBe('It takes a 1 penalty to hit.');
    });

    it('takes a hyphen between two small words for a speck where two pictures read a space and the book has no such word', () => {
      const line = lore('It takes a Bonus Action on-its turn, not after.', 'It takes a Bonus Action on-its turn, not after.');
      const known = book({ onits: 1 }, { onits: 1 });
      expect(voted(line, known, 'Bonus Action on-its turn, not\nBonus Action on its turn, not\nBonus Action on its turn, not')).toBe('It takes a Bonus Action on its turn, not after.');
      expect(voted(line, known, 'Bonus Action on-its turn, not\nBonus Action on its turn, not')).toBe('It takes a Bonus Action on-its turn, not after.');
      // a compound of other words is left alone, and asks for no look
      expect(wanted(lore('It goes to a far-off place.', 'It goes to a far-off place.'), known)).toEqual([]);
    });

    it('takes a semicolon before a word in small letters for a comma where two pictures read one, and more than read ours', () => {
      const line = lore('It makes two attacks; using its claws.', 'It makes two attacks; using its claws.');
      expect(voted(line, PAGE, 'makes two attacks; using its\nmakes two attacks, using its\nmakes two attacks, using its')).toBe('It makes two attacks, using its claws.');
      expect(voted(line, PAGE, 'makes two attacks; using its\nmakes two attacks; using its')).toBe('It makes two attacks; using its claws.');
      // before a word with a capital the semicolon is not doubted
      expect(wanted(lore('It resists Fire, Poison; Charmed too.', 'It resists Fire, Poison; Charmed too.'))).toEqual([]);
    });
  });

  describe('specks at a line’s end', () => {
    it('go where the layer has the line up to them: marks, and short words read with little confidence', () => {
      expect(read({ labels: [{ text: 'Skills Stealth +6 an', layer: 'Skills Stealth +6', confidence: [92, 92, 92, 45] }, 'CR 1/4 (XP 50; PB +2)'] }).fields.skillsaves).toEqual([{ stealth: 6 }]);
      expect(read({ type: [{ text: 'Medium Beast, Unaligned (', layer: 'Medium Beast, Unaligned' }] }).fields.alignment).toBe('Unaligned');
      expect(read({ labels: [{ text: 'Senses Passive Perception 17 4 :', layer: 'Senses Passive Perception 17', confidence: [92, 92, 92, 92, 20, 92] }, 'CR 1/4 (XP 50; PB +2)'] }).fields.senses).toBe('Passive Perception 17');
    });

    it('stay where they may be words: read with confidence, long, or where the layer has not the line', () => {
      expect(voted(lore('It ends on it', 'It ends on'))).toBe('It ends on it');
      expect(voted(lore('It ends on them', 'It ends on', { confidence: [92, 92, 92, 92, 30] }))).toBe('It ends on them');
      expect(voted({ body: [30, 'TRAITS', 15, { text: 'Lore. It ends on an', confidence: [92, 92, 92, 92, 30] }] })).toBe('It ends on an');
    });
  });

  describe('a hyphen lost at the line’s end', () => {
    const known = book({ counterspell: 3, counter: 1, spell: 40 }, { counterspell: 4 });
    const line = (next: string): Partial<HoundParts> => lore('The warden casts Counter', 'The warden casts Counter-', {}, [next]);

    it('is put back where the layer has it and the book knows the two halves as one word', () => {
      expect(voted(line('spell or Shield.'), known)).toBe('The warden casts Counterspell or Shield.');
    });

    it('is not, where the book has no such word, the next line begins with a capital, or nothing is known of the book', () => {
      expect(voted(line('spell or Shield.'), book({ counter: 1, spell: 40 }, {}))).toBe('The warden casts Counter spell or Shield.');
      expect(voted(line('Spell or Shield.'), known)).toBe('The warden casts Counter Spell or Shield.');
      expect(voted(line('spell or Shield.'))).toBe('The warden casts Counter spell or Shield.');
    });
  });

  it('leaves the rows and the heading of the ability table alone', () => {
    const table = [{ text: TABLE_HEADING, layer: 'MOD SAVE MOD SAVE MOD SAVE' }, { text: abilityRow(STRENGTH_ROW), layer: abilityRow(STRENGTH_ROW).map(([text]) => text).join(' ').replace('STR', 'SIR') }, abilityRow(INTELLECT_ROW)];
    expect(read({ table }, book({ mod: 99, str: 99, sir: 99 }, { mod: 99, str: 99, sir: 99 }))).toEqual(read({}));
  });
});

describe('second looks at running text, picture by picture', () => {
  const counts = (entries: Readonly<Record<string, number>>): Map<string, number> => new Map(Object.entries(entries));
  const voted = (text: string, layer: string, look: string, context: ReadContext = PAGE, after: readonly LineSpec[] = []): string | undefined =>
    readLookedAt([houndWith({ body: [30, 'TRAITS', 15, { text: `Lore. ${text}`, layer: `Lore. ${layer}` }, ...after] })], ({ kind }) => (kind === 'line' ? look : ''), context).fields.traits?.[0]?.desc;

  it('takes a picture by the word after the spot where the word before it was misread', () => {
    expect(voted('It moves up to halfits Speed, and bites.', 'It moves up to half its Speed, and bites.', 'up tc half its Speed, and\nup tc half its Speed, and')).toBe('It moves up to half its Speed, and bites.');
  });

  it('takes no word one picture alone reads in place of an odd character, where the book says nothing', () => {
    expect(voted('Roll: +4, réach 5 ft.', 'Roll: +4, r~~ach 5 ft.', 'Roll: +4, reach 5 ft.')).toBe('Roll: +4, réach 5 ft.');
  });

  it('counts a picture of a line of one word only where it reads nothing else', () => {
    const reading = readLookedAt([houndWith({ body: [30, 'TRAITS', 15, 'Lore. It enters the space of the', { text: 'wardens.', layer: 'warden’s.' }] })], ({ kind }) => (kind === 'line' ? 'warden’s.\n| wardens.' : ''), PAGE);
    expect(reading.fields.traits?.[0]?.desc).toBe('It enters the space of the warden\'s.');
  });

  it('takes the layer’s full stop for our comma where it reads as one word with it', () => {
    expect(voted('Difficult Terrain, It takes 5 more.', 'Difficult Terrain. It takes 5 more.', 'Difficult Terrain. It takes\nDifficult Terrain. It takes', { ...PAGE, bothReadings: { ours: counts({}), layer: counts({}) } })).toBe('Difficult Terrain. It takes 5 more.');
  });
});
