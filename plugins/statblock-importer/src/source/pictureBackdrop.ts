import type { RenderedImage } from './pdfTypes';

/**
 * A picture drawn alone (`renderPictureAlone`) made opaque for the players, whose view may be any colour: line art on
 * a transparent ground vanishes on a dark one. A picture that covers its area is kept as drawn. Any other is laid on
 * the paper the book drew it on, the colour most of `around` (the page's plain render of the same area, at any size)
 * shows where the picture is not, so a caption or a rule there does not change it. Where its ink does not show on that
 * paper, or no paper shows, it is laid on white or near black, whichever more of its ink shows on. A coloured picture,
 * a painted vignette, stays on its paper whatever the contrast: the book's designer put it there.
 */

/** Below this alpha a pixel of the picture is seen through. */
const SEEN_THROUGH = 128;
/** A picture with less of its area seen through is kept: a painting whose rect rounds out to part pixels. */
const OPAQUE_ENOUGH = 0.05;
/** Below this alpha the page's render shows the paper, not the picture. */
const UNCOVERED = 16;
/** Below this alpha a pixel is too faint to count as the picture's ink. */
const INKED = 32;
/** WCAG's contrast ratio for graphics. */
const VISIBLE_CONTRAST = 3;
/** The share of the ink, by alpha, that must reach `VISIBLE_CONTRAST` on the paper. */
const VISIBLE_SHARE = 0.5;
/** Mean chroma, as a share of full scale, from which a picture counts as coloured. Grey and sepia ink stay below. */
const COLOURED = 0.12;
/** Fewer paper samples than this, or than `MIN_PAPER_SHARE` of `around`, is no paper. */
const MIN_PAPER_SAMPLES = 16;
const MIN_PAPER_SHARE = 0.01;
const WHITE = [255, 255, 255] as const;
const NEAR_BLACK = [24, 24, 24] as const;
/** Luminance steps of the ink's histogram. */
const STEPS = 256;

type Rgb = readonly [number, number, number];

const LINEAR = Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const luminance = (r: number, g: number, b: number): number => 0.2126 * LINEAR[r]! + 0.7152 * LINEAR[g]! + 0.0722 * LINEAR[b]!;

const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function mostlyOpaque({ rgba }: RenderedImage): boolean {
  let seenThrough = 0;
  for (let at = 3; at < rgba.length; at += 4) if (rgba[at]! < SEEN_THROUGH) seenThrough++;
  return seenThrough < (rgba.length / 4) * OPAQUE_ENOUGH;
}

/** The colour most of `around` shows where `alone` leaves the page uncovered, by 16 steps a channel; null if little does. */
export function paperColour(alone: RenderedImage, around: RenderedImage): Rgb | null {
  const counts = new Uint32Array(4096);
  const sums = new Float64Array(4096 * 3);
  let samples = 0;
  for (let y = 0; y < around.height; y++) {
    const row = Math.min(alone.height - 1, Math.floor(((y + 0.5) * alone.height) / around.height)) * alone.width;
    for (let x = 0; x < around.width; x++) {
      const column = Math.min(alone.width - 1, Math.floor(((x + 0.5) * alone.width) / around.width));
      if (alone.rgba[(row + column) * 4 + 3]! >= UNCOVERED) continue;
      const at = (y * around.width + x) * 4;
      const [r, g, b] = [around.rgba[at]!, around.rgba[at + 1]!, around.rgba[at + 2]!];
      const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      counts[bin]!++;
      sums[bin * 3] = sums[bin * 3]! + r;
      sums[bin * 3 + 1] = sums[bin * 3 + 1]! + g;
      sums[bin * 3 + 2] = sums[bin * 3 + 2]! + b;
      samples++;
    }
  }
  if (samples < Math.max(MIN_PAPER_SAMPLES, around.width * around.height * MIN_PAPER_SHARE)) return null;
  let mode = 0;
  for (let bin = 1; bin < counts.length; bin++) if (counts[bin]! > counts[mode]!) mode = bin;
  const count = counts[mode]!;
  return [Math.round(sums[mode * 3]! / count), Math.round(sums[mode * 3 + 1]! / count), Math.round(sums[mode * 3 + 2]! / count)];
}

interface Ink {
  /** The alpha the ink of each luminance step adds up to. */
  readonly byLuminance: Float64Array;
  readonly total: number;
  readonly coloured: boolean;
}

function inkOf({ rgba }: RenderedImage): Ink {
  const byLuminance = new Float64Array(STEPS);
  let total = 0;
  let chroma = 0;
  for (let at = 0; at < rgba.length; at += 4) {
    const alpha = rgba[at + 3]!;
    if (alpha < INKED) continue;
    const [r, g, b] = [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!];
    const step = Math.min(STEPS - 1, Math.floor(luminance(r, g, b) * STEPS));
    byLuminance[step] = byLuminance[step]! + alpha;
    chroma += alpha * (Math.max(r, g, b) - Math.min(r, g, b));
    total += alpha;
  }
  return { byLuminance, total, coloured: total > 0 && chroma / total / 255 >= COLOURED };
}

/** The share of the ink, by alpha, that reaches `VISIBLE_CONTRAST` on `backdrop`. */
function visibleShare(ink: Ink, [r, g, b]: Rgb): number {
  if (ink.total === 0) return 1;
  const ground = luminance(r, g, b);
  let visible = 0;
  for (let step = 0; step < STEPS; step++) if (contrast((step + 0.5) / STEPS, ground) >= VISIBLE_CONTRAST) visible += ink.byLuminance[step]!;
  return visible / ink.total;
}

function backdropFor(ink: Ink, paper: Rgb | null): Rgb {
  if (paper && (ink.coloured || visibleShare(ink, paper) >= VISIBLE_SHARE)) return paper;
  return visibleShare(ink, NEAR_BLACK) > visibleShare(ink, WHITE) ? NEAR_BLACK : WHITE;
}

function composite({ width, height, rgba }: RenderedImage, [r, g, b]: Rgb): RenderedImage {
  const out = new Uint8ClampedArray(rgba.length);
  for (let at = 0; at < rgba.length; at += 4) {
    const alpha = rgba[at + 3]! / 255;
    out[at] = rgba[at]! * alpha + r * (1 - alpha);
    out[at + 1] = rgba[at + 1]! * alpha + g * (1 - alpha);
    out[at + 2] = rgba[at + 2]! * alpha + b * (1 - alpha);
    out[at + 3] = 255;
  }
  return { width, height, rgba: out };
}

/** `around` is only rendered for a picture that needs a backdrop. */
export function pictureOnBackdrop(alone: RenderedImage, around: () => RenderedImage): RenderedImage {
  if (mostlyOpaque(alone)) return alone;
  return composite(alone, backdropFor(inkOf(alone), paperColour(alone, around())));
}
