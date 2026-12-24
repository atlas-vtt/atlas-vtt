import type { SuspectGlyph } from '../normalise/glyphRemap';
import type { GlyphRemap } from '../pipeline/analysisTypes';
import { familyOf as withoutSubset } from '../source/mupdfText';
import type { ReadingProfile } from './profileTypes';

/** The profile's glyph rules for this book's fonts: one remap per suspect glyph the profile names. */
export function glyphRulesOf(profile: Pick<ReadingProfile, 'glyphs'>, suspects: readonly SuspectGlyph[]): GlyphRemap[] {
  const rules = new Map(profile.glyphs.map((glyph) => [`${glyph.font}|${glyph.space ?? 'unicode'}|${glyph.code}`, glyph.text]));
  return suspects.flatMap((suspect): GlyphRemap[] => {
    const text = rules.get(`${withoutSubset(suspect.font)}|${suspect.space}|${suspect.code}`);
    return text === undefined ? [] : [{ font: suspect.font, space: suspect.space, code: suspect.code, text }];
  });
}
