import type { LayerLine, LayerWord, LineWord, Rect } from './scanTypes';

/** A stretch of a layer line's characters in one face. */
export interface LayerRun {
  readonly text: string;
  /** The left edge of each character of `text`. */
  readonly xs: readonly number[];
  /** The right edge of the last character. */
  readonly x1: number;
  /** The top and bottom of each character's glyph, where the layer gives them. */
  readonly heights?: readonly (readonly [top: number, bottom: number])[];
}

/**
 * The words of one layer line, split at white space. A word reaches from its first character's left
 * edge to where the next character begins (or its run ends), and takes the line's top and bottom:
 * the layer of a scan has no better word boxes than that. Its own top and bottom are its glyphs',
 * where the runs give them, else the line's.
 */
export function wordsOfRuns(runs: readonly LayerRun[], y0: number, y1: number): LineWord[] {
  const words: { text: string; x0: number; x1: number; y0: number; y1: number; top: number; bottom: number }[] = [];
  let word: (typeof words)[number] | null = null;
  for (const run of runs) {
    for (const [i, char] of [...run.text].entries()) {
      if (/\s/.test(char)) {
        word = null;
        continue;
      }
      const [top, bottom] = run.heights?.[i] ?? [y0, y1];
      if (!word) {
        const x = run.xs[i] ?? NaN;
        word = { text: '', x0: x, x1: x, y0, y1, top, bottom };
        words.push(word);
      }
      word.top = Math.min(word.top, top);
      word.bottom = Math.max(word.bottom, bottom);
      word.text += char;
      word.x1 = run.xs[i + 1] ?? run.x1;
    }
  }
  return words;
}

/**
 * The layer's words inside a region of a page raster, in that raster's pixels: the words of every
 * line whose middle lies at the region's height, as far as their own middle lies between its sides.
 */
export function layerWordsIn(lines: readonly LayerLine[], region: Rect, scale: number): LayerWord[] {
  const out: LayerWord[] = [];
  for (const line of lines) {
    const middle = (line.y0 + line.y1) / 2 * scale;
    if (middle < region.y0 || middle > region.y1) continue;
    for (const word of line.words) out.push({ text: word.text, x0: word.x0 * scale, x1: word.x1 * scale, y0: line.y0 * scale, y1: line.y1 * scale });
  }
  return out.filter((word) => (word.x0 + word.x1) / 2 >= region.x0 && (word.x0 + word.x1) / 2 <= region.x1);
}
