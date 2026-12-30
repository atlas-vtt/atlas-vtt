import { maskOfImage } from './mupdfBorrowed';
import type { Font, Image, Matrix, Point, Quad, Rect as MupdfRect, StructuredText } from 'mupdf';
import type { Rect } from '../geometry/rect';
import type { FontRef, ImagePlacement, RawSpan, VectorShape } from './pdfTypes';

/**
 * Reads MuPDF's structured text into spans. MuPDF hands every glyph its own kept `Font` wrapper,
 * and every image block a kept `Image`; both are destroyed here at once (without it a whole book
 * took 466 s instead of 2 s).
 */

export const STEXT_OPTIONS = 'preserve-spans,preserve-images,vectors';

/**
 * For a page whose fonts say no letters: each glyph's number stands for its letter, for of two glyphs near each other that
 * read the same MuPDF keeps one, as of a word printed twice for bold.
 */
export const NAMELESS_STEXT_OPTIONS = `${STEXT_OPTIONS},use-gid-for-unknown-unicode`;

export const REPLACEMENT_CHARACTER = 0xfffd;

export interface TextWalkResult {
  readonly fonts: readonly FontRef[];
  readonly spans: readonly RawSpan[];
  readonly quads: Float32Array;
  /** Baseline origins per glyph, two numbers each, for matching glyphs the device reports. */
  readonly origins: Float32Array;
  readonly images: readonly Omit<ImagePlacement, 'xref'>[];
  readonly vectors: readonly VectorShape[];
}

interface OpenSpan {
  text: string;
  font: number;
  size: number;
  color: number;
  charStart: number;
  origin: readonly [number, number];
  block: number;
  line: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function colorToInt(color: readonly number[]): number {
  const [r = 0, g = r, b = r] = color;
  const channel = (value: number): number => Math.max(0, Math.min(255, Math.round(value * 255)));
  return (channel(r) << 16) | (channel(g) << 8) | channel(b);
}

/** Characters whose mean advance is a font's fingerprint (spike S3: Cairn 2e's bold subset is named `Lora-Regular`). */
const FINGERPRINT_CHARS = 'aenorstuHMS0123';

/** The mean advance of the fingerprint characters the font has, or `null` (CID fonts without a cmap). */
export function meanAdvance(font: Pick<Font, 'encodeCharacter' | 'advanceGlyph'>): number | null {
  let sum = 0;
  let count = 0;
  for (const char of FINGERPRINT_CHARS) {
    const gid = font.encodeCharacter(char.charCodeAt(0));
    if (gid <= 0) continue;
    const advance = font.advanceGlyph(gid, 0);
    if (!Number.isFinite(advance) || advance <= 0) continue;
    sum += advance;
    count++;
  }
  return count === 0 ? null : Math.round((sum / count) * 1000) / 1000;
}

/**
 * A glyph box at most this many ems tall: MuPDF builds a glyph's quad from its font's ascender and
 * descender, and some fonts carry Windows metrics meant for line spacing (the SRD's Cambria: 3.1 em
 * up, 2.5 em down), so a 10 pt line's boxes covered five lines of the page.
 */
const TALL_EM = 2;
/** Such a glyph gets the em box most text faces have (Cambria's own typographic ascender 0.95, descender 0.22). */
const ASCENT_EM = 0.95;
const DESCENT_EM = 0.25;

/** `quad` (ul, ur, ll, lr) of an upright glyph held to `TALL_EM`; other glyphs as MuPDF gives them. */
export function boundedQuad(quad: Quad, origin: Point, size: number): Quad {
  const [, uly = 0, , ury = 0, , lly = 0, , lry = 0] = quad;
  const upright = uly === ury && lly === lry && lly > uly;
  if (!upright || size <= 0 || lly - uly <= TALL_EM * size) return quad;
  const top = Math.max(uly, origin[1] - ASCENT_EM * size);
  const bottom = Math.min(lly, origin[1] + DESCENT_EM * size);
  return [quad[0], top, quad[2], top, quad[4], bottom, quad[6], bottom];
}

export function familyOf(name: string): string {
  return name.replace(/^[A-Z]{6}\+/, '');
}

export function walkText(stext: StructuredText): TextWalkResult {
  const fonts: FontRef[] = [];
  const fontIndex = new Map<number, number>();
  const spans: RawSpan[] = [];
  const quads: number[] = [];
  const origins: number[] = [];
  const images: Omit<ImagePlacement, 'xref'>[] = [];
  const vectors: VectorShape[] = [];
  let block = -1;
  let line = -1;
  let open: OpenSpan | null = null;

  const close = (): void => {
    if (open) spans.push({
      text: open.text, bbox: [open.x0, open.y0, open.x1, open.y1], font: open.font, size: open.size,
      color: open.color, charStart: open.charStart, origin: open.origin, block: open.block, line: open.line, invisible: false,
    });
    open = null;
  };

  const indexOf = (font: Font): number => {
    try {
      const known = fontIndex.get(font.pointer);
      if (known !== undefined) return known;
      const name = font.getName();
      const advance = meanAdvance(font);
      fonts.push({
        name, family: familyOf(name), bold: font.isBold(), italic: font.isItalic(), mono: font.isMono(), serif: font.isSerif(),
        ...(advance === null ? {} : { advance }),
      });
      fontIndex.set(font.pointer, fonts.length - 1);
      return fonts.length - 1;
    } finally {
      font.destroy();
    }
  };

  stext.walk({
    beginTextBlock(): void { block++; },
    beginLine(): void { close(); line++; },
    endLine(): void { close(); },
    onChar(char: string, origin: Point, font: Font, size: number, quad: Quad, color: number[]): void {
      const index = indexOf(font);
      const rgb = colorToInt(color);
      if (!open || open.font !== index || open.size !== size || open.color !== rgb) {
        close();
        open = {
          text: '', font: index, size, color: rgb, charStart: quads.length / 8, origin: [origin[0], origin[1]],
          block, line, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity,
        };
      }
      open.text += char;
      const box = boundedQuad(quad, origin, size);
      quads.push(...box);
      origins.push(origin[0], origin[1]);
      for (let i = 0; i < 8; i += 2) {
        const x = box[i] ?? 0;
        const y = box[i + 1] ?? 0;
        if (x < open.x0) open.x0 = x;
        if (x > open.x1) open.x1 = x;
        if (y < open.y0) open.y0 = y;
        if (y > open.y1) open.y1 = y;
      }
    },
    onImageBlock(bbox: MupdfRect, transform: Matrix, image: Image): void {
      try {
        images.push({ bbox: toRect(bbox), transform: [transform[0], transform[1], transform[2], transform[3], transform[4], transform[5]], ...describeImage(image) });
      } finally {
        image.destroy();
      }
    },
    onVector(bbox: MupdfRect, flags: { isStroked?: boolean; isRectangle?: boolean } | undefined, color: number[]): void {
      vectors.push({ bbox: toRect(bbox), stroked: Boolean(flags?.isStroked), rectangle: Boolean(flags?.isRectangle), color: colorToInt(color) });
    },
  });
  close();
  return { fonts, spans, quads: Float32Array.from(quads), origins: Float32Array.from(origins), images, vectors };
}

function describeImage(image: Image): Pick<ImagePlacement, 'width' | 'height' | 'hasMask' | 'isStencil'> {
  const mask = maskOfImage(image);
  try {
    return { width: image.getWidth(), height: image.getHeight(), hasMask: mask !== null, isStencil: image.getImageMask() };
  } finally {
    mask?.destroy();
  }
}

export function toRect(rect: readonly number[]): Rect {
  return [rect[0] ?? 0, rect[1] ?? 0, rect[2] ?? 0, rect[3] ?? 0];
}
