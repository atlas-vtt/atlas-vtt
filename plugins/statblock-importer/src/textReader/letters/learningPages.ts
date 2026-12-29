import type { TextPages } from '../readTextBook';
import { glyphId, glyphsOf } from './drawnGlyphs';

/** Which pages of a Book with letterless fonts are recognised to learn its letters: a few, on which its glyphs all stand often enough. */

/** How often each glyph stands on each page, by `glyphId`. */
export type GlyphCounts = ReadonlyMap<number, ReadonlyMap<string, number>>;

/** The most pages recognised for it: some seconds each. */
const MOST_PAGES = 12;
/** Readings of a glyph beyond this many tell nothing new; fewer than `LEAST` leave it unsure. */
const ENOUGH = 8;
const LEAST = 3;

export function glyphCounts(pages: TextPages): GlyphCounts {
  const counts = new Map<number, ReadonlyMap<string, number>>();
  for (let page = 0; page < pages.count; page++) {
    const own = new Map<string, number>();
    for (const glyph of pages.read(page, glyphsOf) ?? []) if (glyph.letter === null) own.set(glyphId(glyph), (own.get(glyphId(glyph)) ?? 0) + 1);
    if (own.size > 0) counts.set(page, own);
  }
  return counts;
}

/** Pages enough for the whole Book, and those of `asked` with a glyph that stands too seldom on them. */
export function learningPages(counts: GlyphCounts, asked: readonly number[]): number[] {
  const seen = new Map<string, number>();
  const chosen = new Set<number>();
  const gain = (glyphs: ReadonlyMap<string, number>): number => [...glyphs].reduce((sum, [glyph, times]) => sum + Math.max(0, Math.min(times, ENOUGH - (seen.get(glyph) ?? 0))), 0);
  const take = (page: number): void => {
    chosen.add(page);
    for (const [glyph, times] of counts.get(page) ?? []) seen.set(glyph, (seen.get(glyph) ?? 0) + times);
  };
  while (chosen.size < MOST_PAGES) {
    let best = { page: -1, gain: 0 };
    for (const [page, glyphs] of counts) {
      const own = chosen.has(page) ? 0 : gain(glyphs);
      if (own > best.gain) best = { page, gain: own };
    }
    if (best.page < 0) break;
    take(best.page);
  }
  for (const page of asked) if (!chosen.has(page) && [...(counts.get(page) ?? [])].some(([glyph]) => (seen.get(glyph) ?? 0) < LEAST)) take(page);
  return [...chosen].sort((a, b) => a - b);
}
