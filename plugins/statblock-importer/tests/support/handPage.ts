import type { FontRef, PageContent, RawSpan } from '../../src/source/pdfTypes';

/**
 * A page's content written by hand, as MuPDF hands it over: raw spans of glyphs set left to right, a glyph per
 * character (one for a character outside the BMP too), each `advance` wide and as tall as the text size.
 */

export interface HandRun {
  readonly text: string;
  readonly x: number;
  readonly baseline: number;
  readonly size?: number;
  readonly font?: number;
  /** Each glyph's width; half the size by default. */
  readonly advance?: number;
  /** Points added after the glyph of the character at each index (by code point). */
  readonly gaps?: Readonly<Record<number, number>>;
  /** Glyphs drawn for the run, where they are not one a character. */
  readonly glyphs?: number;
  /** Drawn in render mode 3: in the file, never on the page. */
  readonly invisible?: boolean;
}

export const HAND_FONTS: readonly FontRef[] = [
  { name: 'ABCDEF+Body-Regular', family: 'Body-Regular', bold: false, italic: false, mono: false, serif: false },
  { name: 'ABCDEF+Body-Bold', family: 'Body-Bold', bold: true, italic: false, mono: false, serif: false },
  { name: 'ABCDEF+Symbol', family: 'Symbol', bold: false, italic: false, mono: false, serif: false },
];

export function handPage(runs: readonly HandRun[], index = 0): PageContent {
  const quads: number[] = [];
  const spans: RawSpan[] = runs.map((run, line) => {
    const size = run.size ?? 10;
    const advance = run.advance ?? size / 2;
    const charStart = quads.length / 8;
    let x = run.x;
    const [top, bottom] = [run.baseline - 0.8 * size, run.baseline + 0.2 * size];
    const count = run.glyphs ?? [...run.text].length;
    for (let at = 0; at < count; at++) {
      quads.push(x, top, x + advance, top, x, bottom, x + advance, bottom);
      x += advance + (run.gaps?.[at] ?? 0);
    }
    return { text: run.text, bbox: [run.x, top, x, bottom], font: run.font ?? 0, size, color: 0, charStart, origin: [run.x, run.baseline], block: 0, line, invisible: run.invisible ?? false };
  });
  return { index, width: 600, height: 800, fonts: HAND_FONTS, spans, quads: Float32Array.from(quads), unmapped: [], images: [], vectors: [] };
}
