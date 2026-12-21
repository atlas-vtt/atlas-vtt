import type { Rect } from '../geometry/rect';

/** What the pipeline makes of a page and a book. Plain data: it crosses the worker and goes to IndexedDB. */

export type SpanId = `p${number}:s${number}`;

/** Why a span is left out of values: never seen, off the page, or repeated on many pages. */
export type NoiseKind = 'off-page' | 'invisible' | 'repeating';

/** A glyph's identity in its font: its Unicode code point, or its glyph id where it has none. */
export interface GlyphKey {
  readonly font: string;
  readonly space: 'unicode' | 'gid';
  readonly code: number;
}

/** A rule of the book: this glyph of this font is this text. */
export interface GlyphRemap extends GlyphKey {
  readonly text: string;
}

/** A glyph in a span whose text is not known yet: shown as a chip, never written as is. */
export interface GlyphMark extends GlyphKey {
  readonly index: number;
}

export interface TextSpan {
  readonly id: SpanId;
  readonly text: string;
  readonly bbox: Rect;
  readonly baseline: number;
  /** Style key (`styleTable.ts`): family, size bucket, colour, bold, italic, caps. */
  readonly style: string;
  readonly family: string;
  readonly size: number;
  readonly color: number;
  readonly noise: NoiseKind | null;
  /** `caption` for text in the book's caption-only fonts: kept for art, out of values. */
  readonly role: 'caption' | null;
  readonly glyphs: readonly GlyphMark[];
}

export type HyphenDecision = 'keep' | 'join' | 'unsure';

export interface TextLine {
  readonly id: string;
  /** Indices into the page's spans, left to right. */
  readonly spans: readonly number[];
  readonly bbox: Rect;
  readonly baseline: number;
  readonly text: string;
  /** How a hyphen ending this line joins the next line's first word, or `null` without one. */
  readonly endHyphen: HyphenDecision | null;
}

export interface TextBlock {
  readonly id: string;
  /** Indices into the page's lines, top to bottom. */
  readonly lines: readonly number[];
  readonly bbox: Rect;
}

export interface Region {
  readonly id: string;
  readonly bbox: Rect;
  /** Index into the page's containers when the region lies in a box, else `null`. */
  readonly container: number | null;
  /** Column of the page the region starts in, counted from the left. */
  readonly column: number;
  /** Indices into the page's blocks, in reading order. */
  readonly blocks: readonly number[];
}

export interface PageAnalysis {
  readonly page: number;
  readonly width: number;
  readonly height: number;
  readonly spans: readonly TextSpan[];
  readonly lines: readonly TextLine[];
  readonly blocks: readonly TextBlock[];
  /** Regions in reading order: top to bottom, columns left to right, a box as one item of the flow. */
  readonly regions: readonly Region[];
  readonly containers: readonly Rect[];
}

/**
 * A line that repeats on many pages at one place: a running head, a folio, a buyer watermark.
 * Matched by its exact text anywhere, or in the page's outer bands by its text without digits
 * (`shape`) or by its style (`pageNoise.ts`).
 */
export interface RepeatingLine {
  readonly kind: 'text' | 'shape' | 'style';
  readonly value: string;
  /** Left edge, right edge and middle height as shares of the page's size. */
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
}

/** What the pipeline knows about the whole book when it lays out one page. */
export interface BookContext {
  readonly pageCount: number;
  readonly repeating: readonly RepeatingLine[];
  readonly glyphs: readonly GlyphRemap[];
  /** Font families the book sets only its art captions in. */
  readonly captionFonts: readonly string[];
  /** Book-level decisions for line-end hyphens, by `left|right` in lower case. */
  readonly hyphens: Readonly<Record<string, HyphenDecision>>;
}

export const EMPTY_CONTEXT: BookContext = { pageCount: 0, repeating: [], glyphs: [], captionFonts: [], hyphens: {} };
