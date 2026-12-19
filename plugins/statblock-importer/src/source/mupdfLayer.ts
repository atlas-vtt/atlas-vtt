import type { Font, Point, Quad, Rect as MupdfRect, StructuredText } from 'mupdf';
import { wordsOfRuns } from '../scan/layerWords';
import { boundedQuad } from './mupdfText';
import type { LayerLine } from '../scan/scanTypes';

/**
 * A page's whole text layer as lines of words, for reading scanned books: the text a recogniser
 * laid under or over the page's picture, whether it is drawn invisibly or hidden by the picture.
 * Lines are MuPDF's own (the pipeline's structured text splits a line wherever its font or size
 * changes, which in such a layer is at every word), and their white space is kept as it is.
 */

export const LAYER_STEXT_OPTIONS = 'preserve-whitespace';

/** A stretch of a line in one font and size, with the left edge of each of its characters. */
interface OpenRun {
  readonly font: string;
  /** The size of the run's first character, to a tenth of a point. */
  readonly size: number;
  text: string;
  readonly xs: number[];
  /** Each character's top and bottom, held to its em as the book's glyphs are (`boundedQuad`). */
  readonly heights: (readonly [number, number])[];
  x1: number;
}

/**
 * A character joins a run whose size is this close to its own. The run's size is kept to a tenth
 * of a point, as in the layers the scan reader was made and measured with: text set in a size off
 * a tenth is a run per character there, and a word then ends at its last character's right edge.
 */
const SAME_SIZE = 0.01;

export function walkLayerLines(stext: StructuredText): LayerLine[] {
  const lines: LayerLine[] = [];
  /** Font names by wrapper pointer: a name is read once per font, not once per character. */
  const names = new Map<number, string>();
  let box: MupdfRect | null = null;
  let runs: OpenRun[] = [];
  stext.walk({
    beginLine(bbox: MupdfRect): void {
      box = bbox;
      runs = [];
    },
    onChar(char: string, origin: Point, font: Font, size: number, quad: Quad): void {
      // MuPDF keeps a wrapper of the font for every character; it is given back at once.
      let name = names.get(font.pointer);
      try {
        if (name === undefined) {
          name = font.getName();
          names.set(font.pointer, name);
        }
      } finally {
        font.destroy();
      }
      const left = Math.min(quad[0], quad[4]);
      const right = Math.max(quad[2], quad[6]);
      const held = boundedQuad(quad, origin, size);
      const height = [Math.min(held[1], held[3], held[5], held[7]), Math.max(held[1], held[3], held[5], held[7])] as const;
      const last = runs[runs.length - 1];
      if (last && last.font === name && Math.abs(last.size - size) < SAME_SIZE) {
        last.text += char;
        last.xs.push(left);
        last.heights.push(height);
        last.x1 = Math.max(last.x1, right);
      } else {
        runs.push({ font: name, size: Math.round(size * 10) / 10, text: char, xs: [left], heights: [height], x1: right });
      }
    },
    endLine(): void {
      if (box && runs.length > 0) {
        const [x0, y0, x1, y1] = box;
        lines.push({ text: runs.map((run) => run.text).join(''), x0, y0, x1, y1, words: wordsOfRuns(runs, y0, y1) });
      }
      box = null;
      runs = [];
    },
  });
  return lines;
}
