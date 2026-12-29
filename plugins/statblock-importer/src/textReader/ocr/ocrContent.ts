import { unionAll, type Rect } from '../../geometry/rect';
import type { FontRef, PageContent, RawSpan } from '../../source/pdfTypes';
import type { OcrTextLine, OcrTextPage, OcrTextWord } from './ocrText';
import type { OcrStyles } from './ocrStyles';

/**
 * A page's content with its text as our recogniser read it, in the shape MuPDF hands a page with
 * text: one span per run of words of one type on a line, each glyph with a quad. The text pipeline
 * then lays it out, reads its styles and detects its statblocks as on any page with text. What the
 * page draws besides text (its pictures, its shapes) stays as the PDF has it.
 */

/**
 * One face for recognised text and one for each of its bold and italic, as a PDF names those faces
 * apart: the pipeline tells a run-in label from its value by face and colour (`inkOf`), so a bold
 * label in the body's face would be no label. Size tells the rest apart; all is set in black.
 */
export const OCR_FAMILY = 'Recognised';
/** By weight and lean: regular, bold, italic, bold italic. */
const FONTS: readonly FontRef[] = (['', '-Bold', '-Italic', '-BoldItalic'] as const).map((face, index): FontRef => ({
  name: `${OCR_FAMILY}${face}`, family: `${OCR_FAMILY}${face}`, bold: index % 2 === 1, italic: index >= 2, mono: false, serif: false,
}));

interface Typed {
  readonly word: OcrTextWord;
  readonly size: number;
  readonly bold: boolean;
  readonly italic: boolean;
}

/**
 * A gap between two words wider than this many times their size is no word space: the recogniser
 * runs words of two columns into one line where their baselines meet.
 */
const COLUMN_GAP_EM = 1.5;
const SPECK_CONFIDENCE = 30;
const FAINT_CONFIDENCE = 60;

function sameRun(a: Typed, b: Typed): boolean {
  return a.size === b.size && a.bold === b.bold && a.italic === b.italic && b.word.box[0] - a.word.box[2] <= COLUMN_GAP_EM * Math.max(a.size, b.size);
}

/** Rules, borders and ornament read as characters: no text, however sure the recogniser is. */
const MARK = /^[|¦~_\\]+$/;

/**
 * What the recogniser read in no print: a box's border or an ornament (`MARK`), a mark it doubts
 * with no letter or figure in it (a speck), or a word it doubts that has no dark ink at all (the
 * texture of a picture). Left in, a mark opening a name line gives the line its look and hides the
 * name.
 */
function isSpeck(word: OcrTextWord): boolean {
  return MARK.test(word.text) || (word.confidence < SPECK_CONFIDENCE && !/[\p{L}\p{N}]/u.test(word.text)) || (word.confidence < FAINT_CONFIDENCE && !word.inked);
}

/** Runs of words of one type standing close, in the line's order. */
function runsOf(line: OcrTextLine, styles: OcrStyles): Typed[][] {
  const runs: Typed[][] = [];
  for (const word of line.words) {
    if (isSpeck(word)) continue;
    const size = styles.sizeOf(line, word);
    const typed = { word, size, bold: styles.bold(line, word), italic: styles.italic(line, word) };
    const last = runs[runs.length - 1];
    const previous = last?.[last.length - 1];
    if (last && previous && sameRun(previous, typed)) last.push(typed);
    else runs.push([typed]);
  }
  return runs;
}

/**
 * Each glyph of the word an equal share of its box; a space between two words fills the gap, and
 * one ends a run that a word of the same line follows, as a PDF's text has it: without it, two runs
 * of capitals in different sizes would be joined as small capitals into one word.
 */
function glyphQuads(run: readonly Typed[], quads: number[], unsure: Set<number>, following: OcrTextWord | undefined): string {
  let text = '';
  run.forEach(({ word }, index) => {
    const [x0, y0, x1, y1] = word.box;
    const chars = [...word.text];
    const width = (x1 - x0) / Math.max(1, chars.length);
    const from = quads.length / 8;
    chars.forEach((char, at) => {
      quads.push(x0 + at * width, y0, x0 + (at + 1) * width, y0, x0 + at * width, y1, x0 + (at + 1) * width, y1);
      // A character outside the BMP takes two UTF-16 units, each with a glyph.
      if (char.length > 1) quads.push(x0 + at * width, y0, x0 + (at + 1) * width, y0, x0 + at * width, y1, x0 + (at + 1) * width, y1);
    });
    if (word.unsure) for (let glyph = from; glyph < quads.length / 8; glyph++) unsure.add(glyph);
    text += word.text;
    const next = run[index + 1]?.word ?? (index === run.length - 1 ? following : undefined);
    if (next) {
      quads.push(x1, y0, next.box[0], y0, x1, y1, next.box[0], y1);
      text += ' ';
    }
  });
  return text;
}

export function ocrContent(content: PageContent, page: OcrTextPage, styles: OcrStyles): PageContent {
  const quads: number[] = [];
  const unsure = new Set<number>();
  const spans: RawSpan[] = [];
  page.lines.forEach((line, lineIndex) => {
    const runs = runsOf(line, styles);
    runs.forEach((run, runIndex) => {
      const first = run[0];
      if (!first) return;
      const following = runs[runIndex + 1]?.[0]?.word;
      const charStart = quads.length / 8;
      const text = glyphQuads(run, quads, unsure, following);
      const bbox: Rect = unionAll(run.map(({ word }) => word.box)) ?? first.word.box;
      spans.push({ text, bbox, font: (first.bold ? 1 : 0) + (first.italic ? 2 : 0), size: first.size, color: 0, charStart, origin: [first.word.box[0], line.baseline], block: 0, line: lineIndex, invisible: false });
    });
  });
  return { ...content, fonts: FONTS, spans, quads: Float32Array.from(quads), unmapped: [], ...(unsure.size > 0 ? { unsure } : {}) };
}
