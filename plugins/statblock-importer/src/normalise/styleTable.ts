import type { FontRef } from '../source/pdfTypes';

/**
 * Styles: `(font family without subset prefix, size bucket of 0.5 pt, colour, bold, italic, caps)`.
 * A book uses a few dozen; each later gets a role (name, label, value…). The key is the style's id.
 */

export const SIZE_BUCKET = 0.5;
/** Advance fingerprints within this many em are one font (spike S3: merges per-card subsets, splits weights). */
export const ADVANCE_BUCKET = 0.012;

const BOLD_NAME = /bold|black|heavy|semibold|demi/i;
const ITALIC_NAME = /italic|oblique/i;
const LETTER = /\p{L}/u;

export interface StyleTraits {
  readonly family: string;
  /** The font's advance fingerprint in buckets of `ADVANCE_BUCKET`, or `null` where it has none. */
  readonly advance: number | null;
  readonly size: number;
  readonly color: number;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly caps: boolean;
}

export function sizeBucket(size: number): number {
  return Math.round(size / SIZE_BUCKET) * SIZE_BUCKET;
}

/** Text in capitals: at least two letters and none in lower case. */
export function isCaps(text: string): boolean {
  let letters = 0;
  for (const char of text) {
    if (!LETTER.test(char)) continue;
    if (char !== char.toUpperCase()) return false;
    if (char !== char.toLowerCase()) letters++;
  }
  return letters >= 2;
}

export function styleTraits(font: FontRef, size: number, color: number, text: string): StyleTraits {
  return {
    family: font.family,
    advance: font.advance === undefined ? null : Math.round(font.advance / ADVANCE_BUCKET),
    size: sizeBucket(size),
    color,
    bold: font.bold || BOLD_NAME.test(font.family),
    italic: font.italic || ITALIC_NAME.test(font.family),
    caps: isCaps(text),
  };
}

export function styleKey(traits: StyleTraits): string {
  const flags = `${traits.bold ? 'b' : ''}${traits.italic ? 'i' : ''}${traits.caps ? 'c' : ''}`;
  return `${faceOf(traits)}|${traits.size}|${traits.color.toString(16).padStart(6, '0')}|${flags}`;
}

/** The font as the book uses it: family name plus advance fingerprint. */
export function faceOf(traits: Pick<StyleTraits, 'family' | 'advance'>): string {
  return traits.advance === null ? traits.family : `${traits.family}~${traits.advance}`;
}

/** A style without its bold, italic and caps flags: the font, size bucket and colour a line is set in. */
export function lookOf(style: string): string {
  const cut = style.lastIndexOf('|');
  return cut < 0 ? style : style.slice(0, cut);
}

export interface StyleEntry extends StyleTraits {
  readonly key: string;
  chars: number;
  spans: number;
  readonly pages: Set<number>;
  sample: string;
}

export type StyleTable = Map<string, StyleEntry>;

/** Counts one span of a style. The first span with some text becomes the style's sample. */
export function countStyle(table: StyleTable, traits: StyleTraits, text: string, page: number): void {
  const key = styleKey(traits);
  const entry = table.get(key) ?? { ...traits, key, chars: 0, spans: 0, pages: new Set<number>(), sample: '' };
  entry.chars += text.length;
  entry.spans += 1;
  entry.pages.add(page);
  if (!entry.sample && text.trim().length >= 3) entry.sample = text.trim().slice(0, 60);
  table.set(key, entry);
}

/** Styles by the amount of text set in them, most first. */
export function stylesByUse(table: StyleTable): StyleEntry[] {
  return [...table.values()].sort((a, b) => b.chars - a.chars || a.key.localeCompare(b.key));
}
