import type { PageContent } from '../../source/pdfTypes';

/**
 * The glyphs of a page whose fonts say no letter for them, as they are drawn: each known by its font and its number in
 * it, which are the same wherever the Book draws that letter.
 */

export interface DrawnGlyph {
  readonly font: string;
  readonly gid: number;
  /** The letter the file says after all, as for a few glyphs of another font; `null` for the ones to learn. */
  readonly letter: string | null;
  readonly x0: number;
  readonly x1: number;
  readonly baseline: number;
  readonly size: number;
}

/** Fewer glyphs without a letter on a page are its bullets and ornaments; fewer letters are no text. */
export const MIN_PAGE_GLYPHS = 20;

export const glyphId = ({ font, gid }: Pick<DrawnGlyph, 'font' | 'gid'>): string => `${font}|${gid}`;

/** The glyphs and letters of the page, in the order it draws them; spaces the file says are none. */
export function glyphsOf(content: PageContent): DrawnGlyph[] {
  const gids = new Map(content.unmapped.map((glyph) => [`${glyph.span}:${glyph.index}`, glyph.gid]));
  return content.spans.flatMap((span, at) => (span.invisible ? [] : Array.from(span.text, (char, index): DrawnGlyph[] => {
    const gid = gids.get(`${at}:${index}`) ?? null;
    // Number 0 stands for every letter the font lacks.
    if (gid === null ? char.trim() === '' : gid <= 0) return [];
    const quad = (span.charStart + index) * 8;
    return [{ font: content.fonts[span.font]?.name ?? '', gid: gid ?? 0, letter: gid === null ? char : null, x0: content.quads[quad] ?? 0, x1: content.quads[quad + 2] ?? 0, baseline: span.origin[1], size: span.size }];
  }).flat()));
}

/** The page's text is drawn in fonts that say none of its letters: it reads as no text at all, and is no picture. */
export function isUnlettered(content: PageContent): boolean {
  if (content.unmapped.length < MIN_PAGE_GLYPHS) return false;
  let letters = 0;
  for (const span of content.spans) if (!span.invisible) letters += span.text.match(/\p{L}/gu)?.length ?? 0;
  return letters < MIN_PAGE_GLYPHS;
}
