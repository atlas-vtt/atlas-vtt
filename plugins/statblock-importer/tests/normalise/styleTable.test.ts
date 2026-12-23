import { describe, expect, it } from 'vitest';
import { countStyle, isCaps, sizeBucket, styleKey, stylesByUse, styleTraits, type StyleTable } from '../../src/normalise/styleTable';

const FONT = { name: 'ABCDEF+QuestaSans-Bold', family: 'QuestaSans-Bold', bold: false, italic: false, mono: false, serif: true };

describe('styles', () => {
  it('buckets sizes by half a point', () => {
    expect(sizeBucket(8.24)).toBe(8);
    expect(sizeBucket(8.26)).toBe(8.5);
  });

  it('tells capitals from mixed case', () => {
    expect(isCaps('COURTIER')).toBe(true);
    expect(isCaps('HP: 3')).toBe(true);
    expect(isCaps('Tier 1')).toBe(false);
    expect(isCaps('A')).toBe(false);
  });

  it('reads bold and italic from the name when the font does not say', () => {
    const traits = styleTraits(FONT, 9.1, 0x231f20, 'Difficulty:');
    expect(traits).toMatchObject({ family: 'QuestaSans-Bold', size: 9, bold: true, italic: false, caps: false });
    expect(styleKey(traits)).toBe('QuestaSans-Bold|9|231f20|b');
    expect(styleKey(styleTraits({ ...FONT, family: 'Slab-LightItalic' }, 8, 0, 'NAME'))).toBe('Slab-LightItalic|8|000000|ic');
  });

  it('counts styles, keeps a sample and sorts by use', () => {
    const table: StyleTable = new Map();
    const body = styleTraits({ ...FONT, family: 'Body' }, 8, 0, 'x');
    countStyle(table, body, 'An ambitious socialite.', 1);
    countStyle(table, body, 'More text', 2);
    countStyle(table, styleTraits(FONT, 9, 0, 'Difficulty:'), 'Difficulty:', 1);
    const sorted = stylesByUse(table);
    expect(sorted[0]).toMatchObject({ family: 'Body', spans: 2, sample: 'An ambitious socialite.' });
    expect(sorted[0]?.pages.size).toBe(2);
  });
});
