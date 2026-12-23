import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';
import type { BookLine } from '../../src/detect/detectTypes';
import type { PageGlyphs } from '../../src/pipeline/pageGlyphs';
import type { LayerLine } from '../../src/scan/scanTypes';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import { layOutTextBook, type LaidOutBook } from '../../src/textReader/readTextBook';
import { PAGE_HEIGHT, PAGE_WIDTH, PageWriter } from '../fixtures/pdf/pageWriter';

/**
 * One invented page drawn in the standard fonts and read through MuPDF twice, as the plugin reads it: the text layer
 * Extract's screen takes words from, and the book's lines the learner reads, with the glyphs of the page they were read
 * from. A line is drawn piece after piece, each piece in its font from where the one before it ended, moved by its
 * `gap` in points, or from its own `x`.
 */

export interface Piece {
  readonly text: string;
  readonly font?: 'body' | 'bold' | 'symbol';
  readonly gap?: number;
  /** Points from the page's left edge, in place of following the piece before. */
  readonly x?: number;
  readonly size?: number;
  /** Drawn in render mode 3: in the file, never on the page. */
  readonly invisible?: boolean;
}

/** A line set at its own baseline (points below the top of the page), in place of `LINE_GAP` below the one before. */
export interface PlacedLine {
  readonly baseline: number;
  readonly pieces: readonly Piece[];
}

export interface DragPage {
  readonly layer: readonly LayerLine[];
  readonly lines: readonly BookLine[];
  readonly glyphs: PageGlyphs | null;
  /** The page laid out as the worker lays out a book, its glyphs read while it was open. */
  readonly laidOut: LaidOutBook;
}

export const LINE_GAP = 16;
const TOP = 80;
const LEFT = 60;
const SIZE = 10;

export function baselineOf(line: number): number {
  return TOP + line * LINE_GAP;
}

export async function dragPage(lines: readonly (readonly Piece[] | PlacedLine)[]): Promise<DragPage> {
  const pdf = await PDFDocument.create();
  const fonts: Record<NonNullable<Piece['font']>, PDFFont> = {
    body: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    symbol: await pdf.embedFont(StandardFonts.Symbol),
  };
  const writer = new PageWriter(pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]), 0);
  let baseline = baselineOf(0) - LINE_GAP;
  for (const line of lines) {
    const pieces = 'pieces' in line ? line.pieces : line;
    baseline = 'pieces' in line ? line.baseline : baseline + LINE_GAP;
    let x = LEFT;
    for (const piece of pieces) {
      const [font, size, from] = [fonts[piece.font ?? 'body'], piece.size ?? SIZE, piece.x ?? x + (piece.gap ?? 0)];
      if (piece.invisible) writer.invisible(from, baseline, piece.text, font, size);
      else x = writer.text(from, baseline, piece.text, font, size);
    }
  }
  const bytes = await pdf.save();
  const { mupdf } = await loadMupdf();
  const opened = openMupdf(mupdf, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
  if (opened.kind !== 'opened') throw new Error(`The page did not open: ${opened.kind}`);
  const { source } = opened;
  try {
    const laidOut = await layOutTextBook({ count: 1, read: (page, use) => use(source.page(page)) }, { profiles: [], skip: [] }, () => Promise.resolve());
    const glyphs = laidOut.glyphs(0);
    return { layer: source.layerLines(0), lines: laidOut.lines, glyphs, laidOut: { ...laidOut, glyphs: (page) => (page === 0 ? glyphs : null) } };
  } finally {
    source.close();
  }
}
