/**
 * Caps of a reading profile (plan §5.6). A profile holds layout facts, never a book's text, so every
 * string is as short as a label, a heading or a font name, and every list as long as a layout
 * needs. `profileValidation.ts` refuses anything larger; `profileFromMapping.ts` leaves out what
 * would not fit, so a saved profile always validates.
 */

export const PROFILE_LIMITS = {
  idLength: 64,
  nameLength: 60,
  /** Faces in `recognise.fonts`, and the length of each. */
  fonts: 64,
  fontLength: 80,
  /** Label patterns in `recognise.labels`. */
  labels: 200,
  glyphs: 512,
  /** A glyph stands for a character or a ligature. */
  glyphText: 4,
  variants: 16,
  variantIdLength: 8,
  /** Per variant. */
  variantLabels: 64,
  slots: 16,
  entries: 16,
  rareLabels: 8,
  /** Looks (`family~advance|size|colour`) and tones (`family|colour|weight`). */
  lookLength: 100,
  shapeLength: 24,
  /** Words of a label, a heading or a field hint: the longest label the corpus prints has four. */
  labelWords: 4,
  labelLength: 40,
  /** A reader pattern, and the letters of its literal text ("Tier ", ": ", " | "). */
  patternLength: 80,
  patternLetters: 24,
  patternFields: 8,
  meaningHints: 64,
} as const;

/** Words of a text, counted as label words are: runs of letters or digits. */
export function wordsOf(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);
}

/** Short enough to be a label or a heading word, never a sentence of the book. */
export function isLabelSized(text: string): boolean {
  return text.length <= PROFILE_LIMITS.labelLength && wordsOf(text).length <= PROFILE_LIMITS.labelWords;
}
