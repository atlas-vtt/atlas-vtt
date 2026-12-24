import { describe, expect, it } from 'vitest';
import type { SuspectGlyph } from '../../src/normalise/glyphRemap';
import { glyphRulesOf } from '../../src/profiles/profileGlyphs';

describe('glyphs of profiles', () => {
  it('applies to every embedded subset of the font in another book', () => {
    const suspect = (font: string, code: number): SuspectGlyph => ({ font, space: 'unicode', code, kind: 'private-use', count: 1, pages: [0] });
    const rules = glyphRulesOf({ glyphs: [{ font: 'Slab-BoldItalic', code: 0xe545, text: '5' }] }, [suspect('XYZABC+Slab-BoldItalic', 0xe545), suspect('XYZABC+Slab-Bold', 0xe545)]);
    expect(rules).toEqual([{ font: 'XYZABC+Slab-BoldItalic', space: 'unicode', code: 0xe545, text: '5' }]);
  });
});
