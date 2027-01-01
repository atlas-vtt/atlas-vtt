import type { Rect } from '../../geometry/rect';
import type { LayerLine } from '../../scan/scanTypes';

/**
 * A Book's pages as our own recogniser read them, where its text layer cannot be trusted (`textSource`):
 * plain data in page points, kept per Book so the minutes of recognition are spent once.
 */

/** Raised whenever pages are recognised otherwise, so a kept reading made before is made again. */
export const OCR_TEXT_VERSION = 3;

/** A word our recogniser read, with what its pixels tell of its type. */
export interface OcrTextWord {
  readonly text: string;
  /** 0 to 100, as the recogniser reports it. */
  readonly confidence: number;
  readonly box: Rect;
  /** Whether any of it is dark ink: the texture of a picture read as a word has none. */
  readonly inked: boolean;
  /** The mean width of its upright strokes, in page points; 0 where it has none. */
  readonly stroke: number;
  /** How far its letters lean: shift right per unit of height, about 0.2 for italic, 0 upright. */
  readonly slant: number;
  /** A number or sign the second look at it did not bear out (`numberLooks.ts`). */
  readonly unsure?: true;
}

export interface OcrTextLine {
  readonly box: Rect;
  /** The y the letters stand on. */
  readonly baseline: number;
  readonly words: readonly OcrTextWord[];
}

export interface OcrTextPage {
  /** Zero-based. */
  readonly page: number;
  readonly lines: readonly OcrTextLine[];
}

export interface OcrText {
  readonly version: number;
  /** The pages recognised, each once, in any order. */
  readonly pages: readonly OcrTextPage[];
}

/**
 * A Book's recognition as it crosses to the PDF worker and lies in a file: JSON text. A teaching step
 * sends it with every request, and the worker reads it only when it lays the Book out again; a
 * string crosses at no cost where the parsed pages took over half a second for a 388-page book.
 */
export type OcrTextJson = string & { readonly ocrTextJson: unique symbol };

export function packOcrText(text: OcrText): OcrTextJson {
  return JSON.stringify(text) as OcrTextJson;
}

/** The recognition the JSON holds; null where it holds none of this version. */
export function unpackOcrText(json: OcrTextJson | null | undefined): OcrText | null {
  if (!json) return null;
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object' || !('version' in parsed) || !('pages' in parsed)) return null;
  const { version, pages } = parsed;
  return version === OCR_TEXT_VERSION && Array.isArray(pages) ? { version, pages: pages as OcrTextPage[] } : null;
}

/** A recognised page's lines as a text layer gives them, for what reads a page's words. */
export function ocrLayerLines(page: OcrTextPage): LayerLine[] {
  return page.lines.map((line) => {
    const [x0, y0, x1, y1] = line.box;
    const words = line.words.map((word) => ({ text: word.text, x0: word.box[0], y0: word.box[1], x1: word.box[2], y1: word.box[3], top: word.box[1], bottom: word.box[3] }));
    return { x0, y0, x1, y1, text: words.map((word) => word.text).join(' '), words };
  });
}
