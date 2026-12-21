import { describe, expect, it } from 'vitest';
import type { ScanFlag } from '../../src/scan/scanTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { detailDoubt, parseDoubt, plainDoubt } from '../../src/scanJob/doubtKind';
import { doubtText } from '../../src/scanJob/doubt';
import { bookPdf, fiveE } from './scanFixtures';

/** One doubt of every family the scan reader raises. */
const SCAN_FLAGS: readonly ScanFlag[] = [
  'STR:doubtful', 'DEX:ambiguous', 'CON:doubtful', 'INT:doubtful', 'WIS:ambiguous', 'CHA:doubtful', 'table-rows:1',
  'ac-from-layer', 'ac-unread', 'ac-doubtful', 'ac-differs:16', 'initiative-unchecked', 'hp-unchecked',
  'no-ac', 'no-hp', 'no-speed', 'no-cr', 'no-name', 'no-meta', 'cr-unread', 'cr-xp-differ', 'pb-differs',
  'heading-unresolved', 'heading-inferred:actions', 'name-unverified', 'stray:Legendary Resistance (3/Day',
];

/** The text reader's, the book's and the route's. */
const OTHER_FLAGS = ['field-check:hp', 'field-misfit:speed', 'added-by-hand', 'box-unread', 'box-not-read'];

const paths = (flag: string): readonly string[] => parseDoubt(flag).paths;

describe('a doubt in plain words', () => {
  it('has a sentence of its own for every doubt a reader raises', () => {
    for (const flag of [...SCAN_FLAGS, ...OTHER_FLAGS]) expect(parseDoubt(flag).kind, flag).not.toBe('other');
    expect(new Set([...SCAN_FLAGS, ...OTHER_FLAGS].map((flag) => doubtText(parseDoubt(flag)))).size).toBeGreaterThan(25);
  });

  it('names what the doubt is about', () => {
    expect(doubtText(parseDoubt('CHA:doubtful'))).toBe('Charisma could not be confirmed from the modifier.');
    expect(doubtText(parseDoubt('name-unverified'))).toBe('The name was not found elsewhere on the page.');
    expect(doubtText(parseDoubt('heading-inferred:actions'))).toBe('The heading above these entries was unreadable; they were filed under Actions.');
    expect(doubtText(parseDoubt('heading-inferred:lair_actions'))).toBe('The heading above these entries was unreadable; they were filed under Lair actions.');
    expect(doubtText(parseDoubt('ac-differs:16'))).toBe('The hidden text of the page gives the armour class as 16.');
    expect(doubtText(detailDoubt('stray', 'Bite. Melee'))).toBe('A line no field took was left out: “Bite. Melee”');
  });

  it('kept in a form this version does not know, is a doubt of the kind other, still said with that form', () => {
    for (const flag of ['speed-odd:fly', 'constructor', 'XYZ:doubtful', 'CHA:odd', 'ac-differs', 'field-check:', 'stray:  ']) {
      expect(parseDoubt(flag), flag).toEqual({ kind: 'other', detail: '', flag, paths: [] });
    }
    expect(doubtText(parseDoubt('speed-odd:fly'))).toBe('A check did not pass (speed-odd:fly).');
  });

  it('kept in a form this version does not know, is read back from a draft as other, and kept as it was', () => {
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['speed-odd:fly', 'ac-doubtful'])], { templateId: null, createMode: 'new', folder: 'Bestiary' });
    const back = parseDraft(JSON.stringify(draftFile(draft)), 'abc');
    expect(back?.statblocks[0]?.doubts.map((doubt) => doubt.kind)).toEqual(['other', 'ac-doubtful']);
    expect(back ? draftFile(back) : null).toEqual(draftFile(draft));
  });
});

describe('the values a doubt is about', () => {
  it('put a score\'s doubt on its cell of the table and on its save', () => {
    expect(paths('CHA:doubtful')).toEqual(['stats.5', 'saves.charisma']);
    expect(paths('STR:ambiguous')).toEqual(['stats.0', 'saves.strength']);
  });

  it('name the fields a doubt is about under their own keys, the one it shows on first', () => {
    expect(paths('hp-unchecked')).toEqual(['hp', 'hit_dice']);
    expect(paths('ac-differs:16')).toEqual(['ac']);
    expect(paths('cr-xp-differ')).toEqual(['cr']);
    expect(paths('no-meta')).toEqual(['size', 'type', 'subtype', 'alignment']);
    expect(paths('heading-inferred:bonus_actions')).toEqual(['bonus_actions']);
    expect(paths('table-rows:1')).toEqual(['stats', 'saves']);
  });

  it('are the field a value of a book with text was read into', () => {
    expect(detailDoubt('field-check', 'hp').paths).toEqual(['hp']);
    expect(detailDoubt('field-misfit', 'adjacent_segments').paths).toEqual(['adjacent_segments']);
  });

  it('are none for a doubt about the whole statblock', () => {
    for (const doubt of [plainDoubt('added-by-hand'), plainDoubt('box-unread'), plainDoubt('box-not-read'), plainDoubt('heading-unresolved'), detailDoubt('stray', 'Bite. Melee')]) expect(doubt.paths, doubt.flag).toEqual([]);
  });
});
