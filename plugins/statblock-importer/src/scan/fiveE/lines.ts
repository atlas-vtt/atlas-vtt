import type { LayerWord, OcrLine, OcrWord, ScanPart } from '../scanTypes';
import { clean } from './textDistance';

/** From this confidence on, a sign at the end of a line is taken as read. */
const SURE_OF_A_SIGN = 80;

/** One recognised line of a statblock, with what the embedded layer has at the same height. */
export interface ReadLine {
  readonly text: string;
  /** The embedded layer's text of the line. */
  readonly layerText: string;
  readonly layerWords: readonly LayerWord[];
  readonly words: readonly OcrWord[];
  /** The recognised words one by one, as `text` has them: `words` has a sign joined to the number it stands before. */
  readonly tokens: readonly OcrWord[];
  /** The line's left edge, counted from the left edge of its part. */
  readonly x0: number;
  readonly y0: number;
  readonly y1: number;
  readonly baseline: number;
  /** The index of its part and that part's role, left edge and width. */
  readonly part: number;
  readonly role: ScanPart['role'];
  readonly left: number;
  readonly width: number;
  /** Baseline to baseline from the line above; infinite at the top of a part. */
  readonly gap: number;
  /** Whether it starts to the right of where the statblock's lines mostly start. */
  readonly indented: boolean;
}

/** A sign that stands apart from its number ("- 3") joins it. */
export function mergeSigns<Word extends LayerWord>(words: readonly Word[]): Word[] {
  const out: Word[] = [];
  for (const word of words) {
    const last = out[out.length - 1];
    if (last && /^[+\-\u2014\u2013\u2212=~]$/.test(last.text) && /^[\dlIO]/.test(word.text) && word.x0 - last.x1 < (word.y1 - word.y0) * 0.9) {
      out[out.length - 1] = { ...last, text: last.text + word.text, x1: word.x1 };
    } else out.push(word);
  }
  return out;
}

function isMark(word: OcrWord): boolean {
  return /^[^A-Za-z0-9]{1,2}$/.test(word.text) && !/^[)\].,;:!?]+$/.test(word.text) && !/^[([]$/.test(word.text);
}

/** A plus sign read with confidence after dice: a sum that goes on in the next line ("10 (2d6 +" / "3)"), no speck. */
function isOpenSum(sign: OcrWord, before: OcrWord | undefined): boolean {
  return sign.text === '+' && sign.confidence >= SURE_OF_A_SIGN && before !== undefined && /\d[dD]\d+$/.test(before.text);
}

function isFaintSpeck(word: OcrWord): boolean {
  return word.confidence < 35 && word.text.length === 1 && !/\d/.test(word.text);
}

/** A line without the specks read as words at its ends: marks of the border, the paper or the back of the leaf. */
function trimmed(line: OcrLine): OcrLine {
  const words = [...line.words];
  for (let last = words[words.length - 1]; words.length > 1 && last && (isMark(last) || isFaintSpeck(last)) && !isOpenSum(last, words[words.length - 2]); last = words[words.length - 1]) words.pop();
  for (let first = words[0]; words.length > 1 && first && isMark(first) && !/^[+\-\u2014\u2013\u2212]$/.test(first.text); first = words[0]) words.shift();
  const first = words[0];
  const last = words[words.length - 1];
  if (words.length === line.words.length || !first || !last) return line;
  return { ...line, words, text: words.map((word) => word.text).join(' '), x0: first.x0, x1: last.x1 };
}

function centreY(box: LayerWord): number {
  return (box.y0 + box.y1) / 2;
}

/**
 * How far the text layer's words lie above or below where the page shows them: some layers place a
 * line by its baseline and font size and end up a line off. Told from the words both readings share:
 * the median of their offsets, or none while fewer than five words are shared.
 */
function layerShift(lines: readonly OcrLine[], layer: readonly LayerWord[]): number {
  const byText = new Map<string, LayerWord[]>();
  for (const word of layer) {
    if (word.text.length >= 4) byText.set(word.text, [...(byText.get(word.text) ?? []), word]);
  }
  const offsets: number[] = [];
  for (const line of lines) {
    for (const word of line.words) {
      if (word.text.length < 4) continue;
      const twins = (byText.get(word.text) ?? []).filter((twin) => Math.abs((twin.x0 + twin.x1) / 2 - (word.x0 + word.x1) / 2) < (word.x1 - word.x0) * 0.5);
      const nearest = twins.map((twin) => centreY(word) - centreY(twin)).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      if (nearest !== undefined) offsets.push(nearest);
    }
  }
  if (offsets.length < 5) return 0;
  offsets.sort((a, b) => a - b);
  return offsets[offsets.length >> 1] ?? 0;
}

function layerWordsAt(part: ScanPart, line: OcrLine, shift: number): LayerWord[] {
  const beside = part.layer.filter((word) => {
    const centre = centreY(word) + shift;
    return centre >= line.y0 - 4 && centre <= line.y1 + 4;
  });
  return mergeSigns(beside.sort((a, b) => a.x0 - b.x0));
}

/** Parts in reading order as flat lines, each with the gap to the line above it. */
export function flatten(parts: readonly ScanPart[]): ReadLine[] {
  const out: Omit<ReadLine, 'indented'>[] = [];
  parts.forEach((part, index) => {
    const width = part.rect.x1 - part.rect.x0;
    const recognised = [...part.ocr].sort((a, b) => a.y0 - b.y0);
    const shift = layerShift(recognised, part.layer);
    let previous: number | null = null;
    for (const raw of recognised) {
      const line = trimmed(raw);
      const text = clean(line.text);
      if (!text) continue;
      const layerWords = layerWordsAt(part, line, shift);
      out.push({
        text,
        layerText: clean(layerWords.map((word) => word.text).join(' ')),
        layerWords,
        words: mergeSigns(line.words),
        tokens: line.words,
        x0: line.x0 - part.rect.x0,
        y0: line.y0,
        y1: line.y1,
        baseline: line.baseline,
        part: index,
        role: part.role,
        left: part.rect.x0,
        width,
        gap: previous === null ? Infinity : line.baseline - previous,
      });
      previous = line.baseline;
    }
  });
  const starts = out.map((line) => line.x0).sort((a, b) => a - b);
  const margin = starts[Math.floor(starts.length * 0.25)] ?? 0;
  return out.map((line) => ({ ...line, indented: line.x0 > margin + line.width * 0.02 }));
}

/** The usual distance from one line to the next. */
export function pitchOf(lines: readonly ReadLine[]): number {
  const gaps = lines.map((line) => line.gap).filter((gap) => Number.isFinite(gap) && gap > 8).sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length * 0.3)] ?? 50;
}

/**
 * Lines of running text as one text: a word divided at a line's end is whole again, while a compound
 * ("60-foot", "self-made-") keeps its hyphen.
 */
export function joinLines(lines: readonly string[]): string {
  let out = '';
  for (const text of lines) {
    if (!out) out = text;
    else if (/\d-$/.test(out) && /^[a-z]/.test(text)) out += text;
    // a compound of capitalised words ("Shape-" / "Shift"): a word divided at the line's end goes on in small letters
    else if (/\b[A-Z][a-z]+-$/.test(out) && /^[A-Z][a-z]/.test(text)) out += text;
    else if (/[A-Za-z]-$/.test(out) && /^[a-z]/.test(text)) {
      const compound = /(?:\d|\b(?:self|half|non))-[A-Za-z]*-$|\d-$/i.test(out) || /-[a-z]+-$/.test(out);
      out = compound ? out + text : out.slice(0, -1) + text;
    } else out += ` ${text}`;
  }
  return out.replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(').trim();
}
