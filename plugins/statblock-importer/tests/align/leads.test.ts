import { describe, expect, it } from 'vitest';
import type { ReadingRules } from '../../src/textReader/align/readingTypes';
import { scoreRow, scoreSlotOf } from '../../src/textReader/align/scoreCells';
import { nameLike } from '../../src/detect/textNorm';

const SCORES = new Set(['str', 'dex', 'wil']);
const rules = (side: ReadingRules['side']): ReadingRules => ({ labels: new Set(), beside: new Set(), side, labelInks: new Set(), entryLook: null, scoreLabels: SCORES });

describe('entry leads and score rows', () => {
  it('takes names, keyword lists and title-cased leads as names, sentences not', () => {
    expect(nameLike('Commanding bleat (thrice a day)')).toBe(true);
    expect(nameLike('Undead, incorporeal, dark sight, immunities')).toBe(true);
    expect(nameLike('Scream into the Void - Action')).toBe(true);
    expect(nameLike('Can cast the following spells at will')).toBe(false);
    expect(nameLike('Carry three of the following spellbooks')).toBe(false);
  });

  it('reads a score row only where a slot opens with its number', () => {
    expect(scoreRow('STR 12 +1 DEX 9 -1', rules('after'))).toBe(true);
    expect(scoreRow('DEX, 8 WIL, spear (d8)', rules('before'))).toBe(false);
  });

  it('reads a slot tag a recogniser ran a stray letter or two onto as that slot, and a spelt-out word as a word', () => {
    const tags = { scoreLabels: new Set(['str', 'dex', 'con', 'cha']) };
    expect(['ConN', 'CONI', 'CHAl', 'Dex'].map((word) => scoreSlotOf(word, tags))).toEqual(['con', 'con', 'cha', 'dex']);
    expect(['Constitution', 'Strength', 'Co'].map((word) => scoreSlotOf(word, tags))).toEqual([null, null, null]);
    expect(scoreSlotOf('Cone', tags, () => false)).toBeNull();
  });
});
