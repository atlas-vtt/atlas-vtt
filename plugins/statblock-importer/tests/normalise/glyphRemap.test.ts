import { describe, expect, it } from 'vitest';
import { countSuspect, mergeInventories, remapChars, remapTable, suspectKind, SUSPECT_PAGES, type SuspectInventory } from '../../src/normalise/glyphRemap';

const FONT = 'ABCDEF+Slab-BoldItalic';

describe('glyph remapping', () => {
  it('tells which code points hide their text', () => {
    expect(suspectKind(0xe540)).toBe('private-use');
    expect(suspectKind(0xf0001)).toBe('private-use');
    expect(suspectKind(0x02)).toBe('control');
    expect(suspectKind(0x85)).toBe('control');
    expect(suspectKind(0xfffd)).toBe('unmapped');
    expect(suspectKind(0x0a)).toBeNull();
    expect(suspectKind(0x41)).toBeNull();
  });

  it('replaces glyphs with a rule, marks the others and reads layout controls as spaces', () => {
    const table = remapTable([
      { font: FONT, space: 'unicode', code: 0xe541, text: '1' },
      { font: FONT, space: 'gid', code: 17, text: '7' },
    ]);
    const raw = 'Tier \n�';
    const { text, marks } = remapChars(raw, [...raw].map((_, index) => index), FONT, table, (index) => (index === 8 ? 17 : undefined));
    expect(text).toBe('Tier 1 7');
    expect(marks).toEqual([{ font: FONT, space: 'unicode', code: 0xe53f, index: 6 }]);
  });

  it('marks an unmapped glyph by its glyph id, and keeps only the characters asked for', () => {
    const { text, marks } = remapChars('a �', [0, 2], FONT, new Map(), () => 42);
    expect(text).toBe('a�');
    expect(marks).toEqual([{ font: FONT, space: 'gid', code: 42, index: 1 }]);
  });

  it('keeps a soft hyphen only where it ends the span', () => {
    const raw = 'chal\u00adlenge shad\u00ad ';
    expect(remapChars(raw, [...raw].map((_, index) => index), FONT, new Map(), () => undefined).text).toBe('challenge shad\u00ad ');
  });

  it('counts suspects per font and code across pages', () => {
    const first: SuspectInventory = new Map();
    for (let page = 0; page < 12; page++) countSuspect(first, { font: FONT, space: 'unicode', code: 0xe541 }, 'private-use', page);
    countSuspect(first, { font: FONT, space: 'unicode', code: 0xe541 }, 'private-use', 3);
    const second: SuspectInventory = new Map();
    countSuspect(second, { font: 'Other', space: 'gid', code: 4 }, 'unmapped', 20);
    const merged = mergeInventories([[...first.values()], [...second.values()]]);
    expect(merged.map((glyph) => [glyph.font, glyph.count])).toEqual([[FONT, 13], ['Other', 1]]);
    expect(merged[0]?.pages).toHaveLength(SUSPECT_PAGES);
  });
});
