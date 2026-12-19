import { mergeInventories, type SuspectGlyph } from '../normalise/glyphRemap';
import { decideHyphen, hyphenKey, type HyphenOverride } from '../normalise/hyphenRule';
import { captionFonts } from '../normalise/captionFonts';
import { findRepeating } from '../normalise/pageNoise';
import type { BookContext, GlyphRemap, HyphenDecision } from './analysisTypes';
import type { PageStyle, PageSummary } from './summarise';

/** The book-level rules, from every page's summary (pure; runs in the worker). */

export interface BookRules {
  readonly glyphs: readonly GlyphRemap[];
  readonly hyphens: readonly HyphenOverride[];
}

export const NO_RULES: BookRules = { glyphs: [], hyphens: [] };

/** The book's most used styles are its body text: never running lines by style alone. */
const BODY_STYLES = 3;

/** `summaries[i]` must be page `i`; pages that could not be read are `null`. */
export function buildBookContext(summaries: readonly (PageSummary | null)[], rules: BookRules): BookContext {
  const words = new Map<string, number>();
  for (const summary of summaries) {
    for (const [word, count] of summary?.words ?? []) words.set(word, (words.get(word) ?? 0) + count);
  }
  const hyphens: Record<string, HyphenDecision> = {};
  for (const summary of summaries) {
    for (const broken of summary?.breaks ?? []) hyphens[hyphenKey(broken.left, broken.right)] = decideHyphen(broken, words, rules.hyphens);
  }
  return {
    pageCount: summaries.length,
    repeating: findRepeating(summaries.map((summary) => summary?.places ?? []), new Set(bookStyles(summaries).slice(0, BODY_STYLES).map((style) => style.key))),
    glyphs: rules.glyphs,
    captionFonts: captionFonts(summaries.flatMap((summary) => summary?.nearArt ?? [])),
    hyphens,
  };
}

export interface BookStyle extends PageStyle {
  readonly pages: number;
}

/** The book's style table, most used first. */
export function bookStyles(summaries: readonly (PageSummary | null)[]): BookStyle[] {
  const styles = new Map<string, { style: PageStyle; chars: number; spans: number; pages: number }>();
  for (const summary of summaries) {
    for (const style of summary?.styles ?? []) {
      const entry = styles.get(style.key) ?? { style, chars: 0, spans: 0, pages: 0 };
      entry.chars += style.chars;
      entry.spans += style.spans;
      entry.pages += 1;
      styles.set(style.key, entry);
    }
  }
  return [...styles.values()]
    .map((entry) => ({ ...entry.style, chars: entry.chars, spans: entry.spans, pages: entry.pages }))
    .sort((a, b) => b.chars - a.chars || a.key.localeCompare(b.key));
}

export function bookSuspects(summaries: readonly (PageSummary | null)[]): SuspectGlyph[] {
  return mergeInventories(summaries.map((summary) => summary?.suspects ?? []));
}
