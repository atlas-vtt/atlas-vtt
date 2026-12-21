import { proportionsOf, shownSize, type Proportions } from './letterHeights';
import type { OcrText, OcrTextLine, OcrTextWord } from './ocrText';

/**
 * The type of each recognised word, told over the whole Book as a PDF's fonts tell it: its size from
 * how far its letters rise (`letterHeights`), snapped to the sizes the Book is set in, bold from
 * strokes thicker than the Book's body text has, italic from letters that lean. The text pipeline
 * tells headings, names and labels by look (font, size, colour), so a look must not splinter over
 * the small differences one word's pixels show from the next's. Colour is left out: a scan's colours
 * vary with the print and the page (a book's red labels scan red on one page and near black on the
 * next), and as a look they split one kind of statblock into several; measured, the two scanned
 * books of the unknown suite read best with none.
 */

/**
 * A word within this share of its line's size is set in the line's size: one word's letters show
 * its height a few hundredths off, and a line takes its look from its first word.
 */
const SAME_SIZE = 0.6;
/** Sizes are counted in steps of this share; neighbouring peaks closer than `PEAK_REACH` steps are one size. */
const SIZE_STEP = 0.02;
const PEAK_REACH = 5;
/** Strokes this much thicker, for the line's size, than the Book's body text has are bold. */
const BOLD_RATIO = 1.3;
/**
 * Strokes this much thicker than most of its line's are bold too, where they are no thinner than the
 * body text's: a run-in label in a low-resolution scan stands out from its line more surely than from
 * the Book.
 */
const LINE_BOLD_RATIO = 1.25;
/**
 * Strokes this much thicker than the body's are bold where they join a bold word through words as
 * thick: a bold name or heading whose thinner letters (small capitals, a scan's lighter patch) would
 * otherwise split it into two weights.
 */
const JOINED_BOLD_RATIO = 1.12;
const MIN_LINE_WORDS = 3;
/** Fewer letters than this tell nothing of a word's weight. */
const MIN_BOLD_LETTERS = 2;
/** Letters leaning this far are italic (`wordSlant`); upright ones lean 0. */
const ITALIC_LEAN = 0.1;
/** A word this short leans by chance as often as not: italic only beside an italic word. */
const MIN_ITALIC_LETTERS = 4;

export interface OcrStyles {
  /** The size the word is set in, in points. */
  sizeOf(line: OcrTextLine, word: OcrTextWord): number;
  /** Judged against the line's size, which its letters tell better than one word's. */
  bold(line: OcrTextLine, word: OcrTextWord): boolean;
  italic(line: OcrTextLine, word: OcrTextWord): boolean;
}

/** Whether the word leans, judged with its neighbours where it is too short to tell alone. */
export function isItalic(line: OcrTextLine, word: OcrTextWord): boolean {
  const leans = (each: OcrTextWord | undefined): boolean => !!each && each.slant >= ITALIC_LEAN;
  const sure = (each: OcrTextWord | undefined): boolean => leans(each) && letters(each?.text ?? '') >= MIN_ITALIC_LETTERS;
  if (!leans(word)) return false;
  const at = line.words.indexOf(word);
  return sure(word) || sure(line.words[at - 1]) || sure(line.words[at + 1]);
}

function weightedMedian(values: readonly (readonly [value: number, weight: number])[]): number | null {
  const sorted = [...values].sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((sum, [, weight]) => sum + weight, 0);
  let seen = 0;
  for (const [value, weight] of sorted) {
    seen += weight;
    if (seen * 2 >= total) return value;
  }
  return null;
}

/** The size the line's words are mostly set in. */
function lineSize(line: OcrTextLine, proportions: Proportions): number | null {
  return weightedMedian(line.words.flatMap((word) => {
    const size = shownSize(line, word, proportions);
    return size === null ? [] : [[size, word.text.length] as const];
  }));
}

/** The sizes the Book is set in: the peaks of its words' sizes, counted by letters on a log scale. */
export function sizePeaks(sizes: readonly (readonly [size: number, weight: number])[]): number[] {
  const step = Math.log1p(SIZE_STEP);
  const counts = new Map<number, number>();
  for (const [size, weight] of sizes) {
    const bin = Math.round(Math.log(size) / step);
    counts.set(bin, (counts.get(bin) ?? 0) + weight);
  }
  const near = (bin: number): number => (counts.get(bin - 1) ?? 0) + (counts.get(bin) ?? 0) + (counts.get(bin + 1) ?? 0);
  const bins = [...counts.keys()].sort((a, b) => near(b) - near(a) || a - b);
  const peaks: number[] = [];
  for (const bin of bins) if (!peaks.some((peak) => Math.abs(peak - bin) <= PEAK_REACH)) peaks.push(bin);
  return peaks.map((bin) => Math.exp(bin * step)).sort((a, b) => a - b);
}

function nearest(peaks: readonly number[], size: number): number {
  return peaks.reduce((best, peak) => (Math.abs(Math.log(peak / size)) < Math.abs(Math.log(best / size)) ? peak : best), peaks[0] ?? size);
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] ?? null : null;
}

function letters(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

export function ocrStyles(text: OcrText): OcrStyles {
  const proportions = proportionsOf(text.pages.flatMap((page) => page.lines));
  const lines = new Map<OcrTextLine, number | null>();
  const sizeOfLine = (line: OcrTextLine): number | null => {
    if (!lines.has(line)) lines.set(line, lineSize(line, proportions));
    return lines.get(line) ?? null;
  };
  /** The word's own size where it stands apart from its line's, else the line's. */
  const unsnapped = (line: OcrTextLine, word: OcrTextWord): number | null => {
    const own = shownSize(line, word, proportions);
    const ofLine = sizeOfLine(line);
    if (ofLine === null) return own;
    return own === null || Math.abs(own - ofLine) <= SAME_SIZE * ofLine ? ofLine : own;
  };
  const sizes: (readonly [number, number])[] = [];
  const strokes: (readonly [number, number])[] = [];
  for (const line of text.pages.flatMap((page) => page.lines)) {
    const ofLine = sizeOfLine(line);
    for (const word of line.words) {
      const size = unsnapped(line, word);
      if (size !== null) sizes.push([size, word.text.length]);
      if (ofLine !== null && word.stroke > 0 && letters(word.text) >= MIN_BOLD_LETTERS) strokes.push([word.stroke / ofLine, letters(word.text)]);
    }
  }
  const peaks = sizePeaks(sizes);
  const body = weightedMedian(strokes);
  const lineStrokes = new Map<OcrTextLine, number | null>();
  const strokeOfLine = (line: OcrTextLine): number | null => {
    if (!lineStrokes.has(line)) lineStrokes.set(line, line.words.length >= MIN_LINE_WORDS ? median(line.words.map((word) => word.stroke)) : null);
    return lineStrokes.get(line) ?? null;
  };
  /** Each word bold by its own strokes, then each word as thick beside a run of them. */
  const lineWeights = (line: OcrTextLine): Set<OcrTextWord> => {
    const size = sizeOfLine(line);
    const ofLine = strokeOfLine(line);
    const ratio = (word: OcrTextWord): number => (body && size && letters(word.text) >= MIN_BOLD_LETTERS ? word.stroke / size / body : 0);
    const sure = line.words.map((word) => ratio(word) >= BOLD_RATIO || (ofLine !== null && word.stroke >= LINE_BOLD_RATIO * ofLine && ratio(word) >= 1));
    const bold = new Set<OcrTextWord>();
    let run: OcrTextWord[] = [];
    let anchored = false;
    line.words.forEach((word, index) => {
      if (sure[index] || ratio(word) >= JOINED_BOLD_RATIO) {
        run.push(word);
        anchored ||= sure[index] ?? false;
      } else {
        if (anchored) for (const each of run) bold.add(each);
        [run, anchored] = [[], false];
      }
    });
    if (anchored) for (const each of run) bold.add(each);
    return bold;
  };
  const boldLines = new Map<OcrTextLine, Set<OcrTextWord>>();
  return {
    sizeOf: (line, word) => {
      const size = unsnapped(line, word) ?? (line.baseline - line.box[1]) / 0.75;
      return Math.round(nearest(peaks, size) * 10) / 10;
    },
    bold: (line, word) => {
      if (!boldLines.has(line)) boldLines.set(line, lineWeights(line));
      return boldLines.get(line)?.has(word) ?? false;
    },
    italic: isItalic,
  };
}
