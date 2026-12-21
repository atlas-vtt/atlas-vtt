/** A cover's shape: its width and height in any one unit, as `aspect-ratio` takes them. */
export interface CoverShape {
  readonly width: number;
  readonly height: number;
}

interface CoverFormat extends CoverShape {
  readonly id: string;
}

/** ISO 216 sizes are all one shape by design; their millimetres are that shape rounded, so A4 and A5 share it exactly. */
const ISO_PORTRAIT: CoverShape = { width: 1, height: Math.SQRT2 };
const ISO_LANDSCAPE: CoverShape = { width: Math.SQRT2, height: 1 };

/**
 * The book formats a cover snaps to: a cover drawn a little off its format (a scan's margin, a rounded pixel size)
 * takes the format's shape, so every book of one format has the same card. The first is the shape a cover has until
 * its picture is read, and the skeleton's (`_book-cards.scss`).
 */
export const COVER_FORMATS: readonly CoverFormat[] = [
  { id: 'letter', width: 8.5, height: 11 },
  { id: 'a4', ...ISO_PORTRAIT },
  { id: 'trade', width: 6, height: 9 },
  { id: 'digest', width: 5.5, height: 8.5 },
  { id: 'a5', ...ISO_PORTRAIT },
  { id: 'square', width: 1, height: 1 },
  { id: 'letter-landscape', width: 11, height: 8.5 },
  { id: 'a4-landscape', ...ISO_LANDSCAPE },
];

export const DEFAULT_COVER: CoverShape = { width: 8.5, height: 11 };

/** How far a cover's height-to-width share may lie from a format's, as a part of it, and still take the format's shape. */
const TOLERANCE = 0.04;
/** A cover of no format keeps its own shape within these shares, so one odd picture never makes every row tall. */
const LOWEST_SHARE = 0.5;
const HIGHEST_SHARE = 2;

/** A cover's height as a share of its width. */
export const heightShare = (shape: CoverShape): number => shape.height / shape.width;

/** The shape a cover of `width` × `height` pixels is shown in: the nearest format within the tolerance, else its own. */
export function coverShape(width: number, height: number): CoverShape {
  if (!(width > 0 && height > 0)) return DEFAULT_COVER;
  const share = height / width;
  let nearest: CoverFormat | null = null;
  let nearestOff = TOLERANCE;
  for (const format of COVER_FORMATS) {
    const off = Math.abs(share / heightShare(format) - 1);
    if (off <= nearestOff && (nearest === null || off < nearestOff)) {
      nearest = format;
      nearestOff = off;
    }
  }
  if (nearest) return { width: nearest.width, height: nearest.height };
  return { width: 1, height: Math.min(HIGHEST_SHARE, Math.max(LOWEST_SHARE, share)) };
}
