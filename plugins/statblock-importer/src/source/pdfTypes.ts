import type { Rect } from '../geometry/rect';

/**
 * What a PDF engine hands the pipeline. Coordinates are PDF points with a top-left origin on the
 * page as displayed (MuPDF's page space). Every record is plain data, so it crosses the worker
 * boundary by structured clone and can be stored in IndexedDB as it is.
 */

export interface PageSize {
  readonly width: number;
  readonly height: number;
  /** The MediaBox in page space; text outside the page bounds (the CropBox) is pasteboard. */
  readonly mediaBox: Rect;
}

export interface OutlineEntry {
  readonly title: string;
  /** Zero-based page index, or `null` for an entry that points nowhere in the file. */
  readonly page: number | null;
  /** The height on the page the entry leads to, in page points; `null` for the top of the page. */
  readonly top: number | null;
  readonly children: readonly OutlineEntry[];
}

export type TextLayerKind = 'all' | 'some' | 'none';

export interface TextCoverage {
  /** Zero-based indices of the pages that were looked at. */
  readonly sampled: readonly number[];
  /** Sampled pages whose visible text holds at least `MIN_PAGE_LETTERS` letters. */
  readonly withText: readonly number[];
  readonly kind: TextLayerKind;
  /**
   * Sampled pages that are scans: one picture over the whole page with next to no text drawn on
   * it (its recognised text is invisible, or lies under the picture). Absent in summaries made
   * before scans were told apart.
   */
  readonly scanned?: readonly number[];
  /**
   * Sampled pages whose text is drawn in fonts that say none of its letters: no text to read as it is, and no picture
   * either. Absent in summaries made before they were told apart.
   */
  readonly unlettered?: readonly number[];
}

export interface PdfDocInfo {
  readonly sha256: string;
  readonly byteLength: number;
  readonly pageCount: number;
  readonly pages: readonly PageSize[];
  readonly outline: readonly OutlineEntry[];
  /** MuPDF's description of the encryption, `null` for an unencrypted file. */
  readonly encryption: string | null;
  /** The file's permissions allow copying text. Atlas respects it: nothing is read when false. */
  readonly mayExtract: boolean;
  readonly textCoverage: TextCoverage;
  readonly title: string | null;
}

export interface FontRef {
  /** The font's name as embedded, subset prefix included: unique per embedded font. */
  readonly name: string;
  /** The name without a subset prefix (`PCIYFT+QuestaSans-Bold` → `QuestaSans-Bold`). */
  readonly family: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly mono: boolean;
  readonly serif: boolean;
  /**
   * Mean advance (em) of `aenorstuHMS0123` in the font, where it has those glyphs: tells one
   * font's weights apart when their subsets share a name, and finds one font in many subsets.
   */
  readonly advance?: number;
}

/**
 * A run of glyphs with one font, size and colour on one line. `text` holds one UTF-16 unit per
 * glyph, and glyph `i` has the quad at `quads[(charStart + i) * 8 …]` of its page.
 */
export interface RawSpan {
  readonly text: string;
  readonly bbox: Rect;
  /** Index into the page's `fonts`. */
  readonly font: number;
  readonly size: number;
  /** `0xRRGGBB`. */
  readonly color: number;
  readonly charStart: number;
  /** The baseline origin of the first glyph. */
  readonly origin: readonly [number, number];
  /** MuPDF's text block and line this span came from, for tie-breaking only. */
  readonly block: number;
  readonly line: number;
  /** Text drawn in render mode 3 or 7: present in the file, never seen on the page. */
  readonly invisible: boolean;
}

/** A glyph whose Unicode MuPDF could not tell (U+FFFD): identified by its font and glyph id. */
export interface UnmappedGlyph {
  readonly span: number;
  readonly index: number;
  readonly gid: number;
}

export interface ImagePlacement {
  readonly bbox: Rect;
  readonly transform: readonly [number, number, number, number, number, number];
  /** The image's object number when it could be told from the page resources, else `null`. */
  readonly xref: number | null;
  readonly width: number;
  readonly height: number;
  /** The image carries a soft mask (alpha) or a mask image. */
  readonly hasMask: boolean;
  /** A one-bit stencil drawn in a fill colour. */
  readonly isStencil: boolean;
}

/** An image as a page draws it, in drawing order (`mupdfPictures.ts`), for the pictures the GM may show the players. */
export interface ImageDraw {
  /** Where the whole image lands, in page points. */
  readonly bbox: Rect;
  /** What of it shows within the page and the clips it is drawn under; `null` where nothing does. */
  readonly visible: Rect | null;
  /** An image; a one-bit stencil drawn in a colour (rules, ornaments); one drawn into a mask or a pattern's tile, never seen as itself. */
  readonly kind: 'image' | 'stencil' | 'mask' | 'pattern';
  /** The book stores it see-through, or draws it through a shape: a figure of its own, no scene in a frame. */
  readonly masked?: true;
}

export interface VectorShape {
  readonly bbox: Rect;
  readonly stroked: boolean;
  readonly rectangle: boolean;
  /** `0xRRGGBB`. */
  readonly color: number;
}

export interface PageContent {
  readonly index: number;
  readonly width: number;
  readonly height: number;
  readonly fonts: readonly FontRef[];
  readonly spans: readonly RawSpan[];
  /** Eight numbers per glyph (ul, ur, ll, lr corners), in span order. */
  readonly quads: Float32Array;
  readonly unmapped: readonly UnmappedGlyph[];
  /** The glyphs, by their place in `quads`, whose letter was read from the picture and is not certain. */
  readonly unsure?: ReadonlySet<number>;
  readonly images: readonly ImagePlacement[];
  readonly vectors: readonly VectorShape[];
}

/** An optional content group (layer) of a PDF document. */
export interface PdfLayer {
  readonly index: number;
  readonly name: string;
  readonly visible: boolean;
  readonly defaultVisible: boolean;
}

/** RGBA pixels, not premultiplied, row by row. */
export interface RenderedImage {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}
