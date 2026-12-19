import type { OcrTextLine, OcrTextWord } from './ocrText';

/**
 * A recognised word's font size from how far its letters rise above the baseline. Letters rise to
 * different heights (ascenders above capitals in most book faces, figures to the capitals or below,
 * the x-height lowest), and each face sets its own proportions, so these are learnt per Book from the
 * lines that show an ascender word beside a word of another kind.
 */

export type LetterClass = 'ascender' | 'capital' | 'figure' | 'x';

/** Ascender height over font size, in the faces books are set in. */
const ASCENDER_SHARE = 0.75;
/** Each kind's height over the ascenders', where the Book shows too few lines to tell. */
const USUAL: Readonly<Record<LetterClass, number>> = { ascender: 1, capital: 0.92, figure: 0.9, x: 0.63 };
/** Fewer lines than this showing a kind beside ascenders leave its usual proportion. */
const MIN_LINES = 8;
const ASCENDER = /[bdfhkl]/;
const CAPITAL = /\p{Lu}/u;
const FIGURE = /^[+\-−–]?\d+[.,;:%]?$/;
const X_ONLY = /^[acemnorsuvwxz]+[.,;:!?'"’]?$/;

export type Proportions = Readonly<Record<LetterClass, number>>;

/** What a word's top shows; null where its letters rise to no one height (`t`, `i`, brackets, a mix). */
export function letterClass(text: string): LetterClass | null {
  if (ASCENDER.test(text)) return 'ascender';
  if (FIGURE.test(text)) return 'figure';
  if (CAPITAL.test(text) && !/[([{]/.test(text)) return 'capital';
  return X_ONLY.test(text) ? 'x' : null;
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] ?? null : null;
}

/** Letters and marks that reach below the baseline. */
const DESCENDER = /[gjpqyQ,;()[\]{}]/;

/**
 * How far the word rises above the baseline: from its own bottom where nothing of it reaches below
 * (the line's baseline is measured at its left end, and a scan's lines slope), else from the line's.
 */
function risen(line: OcrTextLine, word: OcrTextWord): number {
  return (DESCENDER.test(word.text) ? line.baseline : word.box[3]) - word.box[1];
}

/** Each kind's height over the ascenders', as the Book's lines show it. */
export function proportionsOf(lines: Iterable<OcrTextLine>): Proportions {
  const ratios: Record<LetterClass, number[]> = { ascender: [], capital: [], figure: [], x: [] };
  for (const line of lines) {
    const heights: Record<LetterClass, number[]> = { ascender: [], capital: [], figure: [], x: [] };
    for (const word of line.words) {
      const kind = letterClass(word.text);
      if (kind && risen(line, word) > 0) heights[kind].push(risen(line, word));
    }
    const ascender = median(heights.ascender);
    if (!ascender) continue;
    for (const kind of ['capital', 'figure', 'x'] as const) {
      const height = median(heights[kind]);
      if (height) ratios[kind].push(height / ascender);
    }
  }
  const learnt = (kind: LetterClass): number => (ratios[kind].length >= MIN_LINES ? median(ratios[kind]) ?? USUAL[kind] : USUAL[kind]);
  return { ascender: 1, capital: learnt('capital'), figure: learnt('figure'), x: learnt('x') };
}

/** The size the word's letters show, or null where they tell none. */
export function shownSize(line: OcrTextLine, word: OcrTextWord, proportions: Proportions): number | null {
  const kind = letterClass(word.text);
  const height = risen(line, word);
  return kind && height > 0 ? height / (proportions[kind] * ASCENDER_SHARE) : null;
}
