import { overlapArea, rectArea, type Rect } from '../geometry/rect';

/**
 * Caption-only fonts (a handwriting face, say): font families whose text sits almost only beside
 * art and outside boxes. Their text gets the role `caption`: art is matched by it, values never
 * read it. Counted per family, not per style, since a family a book also sets statblocks or
 * folios in is no caption font even where one of its sizes sits by
 * art. Captions are short (a book may set each creature's description beside its art too, in
 * full sentences: no caption). Only real art counts: an image covering most of the page is a
 * background, and one whose area is a quarter covered by lines of text is a frame or texture
 * under a statblock. Captions may sit on their art (written into its corner).
 */

/** Text near art: the art lies within this many points of the text. */
export const CAPTION_DISTANCE = 40;
/** Images covering at least this share of the page are backgrounds. */
export const BACKGROUND_SHARE = 0.8;
/** Images this much covered by lines of text are behind text. */
export const TEXT_BEHIND = 0.25;
const CAPTION_SHARE = 0.9;
/** Captions are short: their spans hold at most this many characters on average. */
const MAX_CAPTION_SPAN = 30;
const MIN_CAPTION_CHARS = 10;
const MIN_CAPTION_PAGES = 2;

export function rectDistance(a: Rect, b: Rect): number {
  const dx = Math.max(0, b[0] - a[2], a[0] - b[2]);
  const dy = Math.max(0, b[1] - a[3], a[1] - b[3]);
  return Math.hypot(dx, dy);
}

/** The page's images that are art: not a background, not under text. */
export function artBoxes(images: readonly Rect[], lines: readonly Rect[], width: number, height: number): Rect[] {
  return images.filter((image) => {
    const area = rectArea(image);
    if (area <= 0 || area >= BACKGROUND_SHARE * width * height) return false;
    const covered = lines.reduce((sum, line) => sum + overlapArea(image, line), 0);
    return covered < TEXT_BEHIND * area;
  });
}

export interface FontNearArt {
  readonly family: string;
  readonly chars: number;
  readonly spans: number;
  /** Characters of the family beside art and outside every box. */
  readonly nearArt: number;
  readonly page: number;
}

export function captionFonts(usage: readonly FontNearArt[]): string[] {
  const totals = new Map<string, { chars: number; spans: number; nearArt: number; pages: Set<number> }>();
  for (const entry of usage) {
    const total = totals.get(entry.family) ?? { chars: 0, spans: 0, nearArt: 0, pages: new Set<number>() };
    total.chars += entry.chars;
    total.spans += entry.spans;
    total.nearArt += entry.nearArt;
    total.pages.add(entry.page);
    totals.set(entry.family, total);
  }
  const busiest = Math.max(0, ...[...totals.values()].map((total) => total.chars));
  return [...totals.entries()]
    .filter(([, total]) => total.chars >= MIN_CAPTION_CHARS && total.pages.size >= MIN_CAPTION_PAGES
      && total.chars < busiest && total.nearArt >= CAPTION_SHARE * total.chars && total.chars <= MAX_CAPTION_SPAN * total.spans)
    .map(([family]) => family)
    .sort();
}
