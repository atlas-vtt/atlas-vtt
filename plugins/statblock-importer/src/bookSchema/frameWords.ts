import type { BookLine } from '../detect/detectTypes';

/** The words the book prints inside a frame, each with its place and its look; laid out from the frame alone, so a neighbour's column never joins a line of it. */

export interface Look {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly color: number;
  readonly face: string;
  readonly size: number;
}

export interface Word extends Look {
  readonly text: string;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly page: number;
  /** The book line it came from. */
  readonly line: number;
  readonly symbol: boolean;
  /** A space is written before it. */
  readonly spaced: boolean;
  /** Its line ends in a hyphen the book closes up in the next word (`join`) or keeps. */
  readonly hyphen: 'join' | 'keep' | null;
  /** A letter of it was read from the page's picture, and is not certain. */
  readonly unsure?: true;
}

export interface Row {
  readonly part: number;
  readonly words: readonly Word[];
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** A letter of a raw span: its text, its left and right edge, and whether it is not certain. */
export type Glyph = readonly [text: string, x0: number, x1: number, unsure?: true];
export type GlyphsOf = (page: number, span: number) => readonly Glyph[] | null;

/** Two letters nearer than this (em) stand in one word, whatever run each was drawn in ("C" + "OOL"). */
const WORD_GAP_EM = 0.13;
const BULLETS = /^[\u2022\u25cf\u25aa\u25a0\u00b7\u2219\u25e6\u2023]$/;

const spanNumber = (id: string): number => Number(id.slice(id.lastIndexOf('s') + 1));

interface Letter extends Look { text: string; x0: number; x1: number; y0: number; y1: number; symbol: boolean; unsure?: true }

function lettersOf(line: BookLine, glyphs: GlyphsOf): Letter[] {
  return line.spans.flatMap((span) => {
    const look = { bold: span.bold, italic: span.italic, color: span.color, face: span.face.split('~')[0] ?? '', size: span.size, y0: span.bbox[1], y1: span.bbox[3], symbol: span.symbol };
    const own = span.raw.map((id) => glyphs(line.page, spanNumber(id)));
    if (own.every((each) => each !== null)) return own.flatMap((each) => (each ?? []).filter(([text]) => text !== '').map(([text, x0, x1, unsure]) => ({ ...look, text, x0, x1, ...(unsure ? { unsure } : {}) })));
    const width = (span.bbox[2] - span.bbox[0]) / Math.max(1, span.text.length);
    return [...span.text].map((text, at) => ({ ...look, text, x0: span.bbox[0] + at * width, x1: span.bbox[0] + (at + 1) * width }));
  });
}

/** A small letter drawn far larger than the word it touches is a picture font's: no word opens so, a large first letter is a capital. */
const isPicture = (letter: { readonly text: string; readonly size: number }, next: { readonly size: number }): boolean => /^\p{Ll}$/u.test(letter.text) && letter.size >= 1.5 * next.size;

const isLetter = (text: string): boolean => /\p{L}/u.test(text);
const median = (numbers: number[]): number => numbers.sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0;

/** Where letters of one print stand too far apart to be one word (em): further than a font's letters stand from each other, whose boxes may overlap. */
function wordGaps(letters: readonly Letter[]): (letter: Letter) => number {
  const gaps = new Map<string, Map<number, number[]>>();
  letters.forEach((letter, at) => {
    const last = letters[at - 1];
    if (!last || last.face !== letter.face || last.size !== letter.size || !isLetter(last.text) || !isLetter(letter.text)) return;
    const own = gaps.get(letter.face) ?? new Map<number, number[]>();
    const sized = own.get(letter.size) ?? [];
    sized.push((letter.x0 - last.x1) / letter.size);
    gaps.set(letter.face, own.set(letter.size, sized));
  });
  const usual = new Map([...gaps].map(([face, own]) => [face, new Map([...own].map(([size, sized]) => [size, sized.length < 4 ? 0 : Math.min(0, median(sized))]))]));
  return (letter) => WORD_GAP_EM + (usual.get(letter.face)?.get(letter.size) ?? 0);
}

export function wordsOf(line: BookLine, glyphs: GlyphsOf): Word[] {
  const out: Word[] = [];
  let open: Letter[] = [];
  let spaced = true;
  /** The last word closed breaks off at a hyphen the book sets only at a line's end. */
  let soft = false;
  const close = (): void => {
    const first = open[0];
    if (first) {
      // A word drawn in several runs (small capitals, a raised letter) has the look of most of it.
      const most = [...open].sort((a, b) => open.filter((each) => each.size === b.size).length - open.filter((each) => each.size === a.size).length || b.size - a.size)[0] ?? first;
      out.push({
        text: open.map((letter) => letter.text).join('').normalize('NFKC').replace(/[\p{Cc}\u00ad]/gu, ''), bold: most.bold, italic: most.italic, color: most.color, face: most.face, size: Math.max(...open.map((letter) => letter.size)),
        x0: Math.min(...open.map((letter) => letter.x0)), x1: Math.max(...open.map((letter) => letter.x1)), y0: Math.min(...open.map((letter) => letter.y0)), y1: Math.max(...open.map((letter) => letter.y1)),
        page: line.page, line: line.index, symbol: open.every((letter) => letter.symbol), spaced, hyphen: null, ...(open.some((letter) => letter.unsure) ? { unsure: true } : {}),
      });
      soft = open.length > 1 && open.at(-1)?.text === '\u00ad';
      spaced = false;
    }
    open = [];
  };
  const letters = lettersOf(line, glyphs);
  const gapAt = wordGaps(letters);
  for (const letter of letters) {
    if (/^\s*$/.test(letter.text)) {
      close();
      spaced = true;
      continue;
    }
    const last = open.at(-1);
    const wide = last !== undefined && letter.x0 - last.x1 > (isLetter(last.text) && isLetter(letter.text) ? gapAt(letter) : WORD_GAP_EM) * Math.min(last.size, letter.size);
    const apart = last !== undefined && (wide || letter.x1 < last.x0 || (open.length === 1 && isPicture(last, letter)) || last.symbol !== letter.symbol || BULLETS.test(letter.text) || BULLETS.test(last.text)
      // "Move:6": a colon ends a label, spaced or not.
      || (last.text === ':' && /\p{L}/u.test(open.at(-2)?.text ?? ''))
      || (last.bold !== letter.bold && last.size === letter.size && /[\p{L}\p{N}]/u.test(letter.text) && !/\p{L}/u.test(last.text)));
    if (apart) close();
    if (wide) spaced = true;
    open.push(letter);
  }
  close();
  const last = out.at(-1);
  if (last && soft) out[out.length - 1] = { ...last, text: `${last.text}-`, hyphen: 'join' };
  else if (last && line.endHyphen && last.text.endsWith('-')) out[out.length - 1] = { ...last, hyphen: line.endHyphen === 'join' ? 'join' : 'keep' };
  return out.filter((word) => word.text !== '');
}

/** A raised letter or a sign drawn on a line of its own ("5" + "th" + ")") closes up with the word it touches. */
function closedUp(words: readonly Word[]): Word[] {
  const out: Word[] = [];
  for (const word of words) {
    const last = out.at(-1);
    if (last && last.line !== word.line && !isPicture(last, word) && !last.symbol && !word.symbol && word.x0 - last.x1 < WORD_GAP_EM * Math.min(last.size, word.size) && word.x0 - last.x1 > -0.3 * word.size) out[out.length - 1] = { ...last, text: last.text + word.text, x1: word.x1, y0: Math.min(last.y0, word.y0), y1: Math.max(last.y1, word.y1), size: Math.max(last.size, word.size), line: Math.max(last.line, word.line), ...(last.unsure || word.unsure ? { unsure: true } : {}) };
    else out.push(word);
  }
  return out;
}

export function rowOf(part: number, words: readonly Word[]): Row {
  const sorted = closedUp([...words].sort((a, b) => a.x0 - b.x0));
  return { part, words: sorted, x0: Math.min(...words.map((word) => word.x0)), x1: Math.max(...words.map((word) => word.x1)), y0: Math.min(...words.map((word) => word.y0)), y1: Math.max(...words.map((word) => word.y1)) };
}

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

/** Whether the word is print another word of the part has over it: a shadow, a bold made of two prints, a piece drawn anew. */
function drawnOver(word: Word, others: readonly Word[]): boolean {
  const height = word.y1 - word.y0;
  let seen = false;
  for (const other of others) {
    if (other === word) seen = true;
    else if (other.x0 <= word.x0 + 1 && other.x1 >= word.x1 - 1 && overlap(other.y0, other.y1, word.y0, word.y1) >= 0.8 * height && other.y1 - other.y0 <= 1.3 * height && other.text.includes(word.text) && (other.text.length > word.text.length || !seen)) return true;
  }
  return false;
}

/** The frame's rows, top to bottom, part by part: the words of one height side by side, however the page's own layout had cut them. `parts` holds the pieces of lines each part means. */
export function frameRows(parts: readonly (readonly (readonly Word[])[])[]): Row[] {
  const taken: Word[] = [];
  return parts.flatMap((own, part) => {
    const near = [...taken, ...own.flat()];
    const byPage = Map.groupBy(near, (word) => word.page);
    const pieces = own.map((words) => words.filter((word) => !drawnOver(word, byPage.get(word.page) ?? [])));
    taken.push(...own.flat());
    const kept = pieces.filter((words) => words.length > 0).map((words) => rowOf(part, words));
    kept.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1 || a.x0 - b.x0);
    const rows: Row[] = [];
    for (const piece of kept) {
      const at = rows.findLastIndex((row) => overlap(row.y0, row.y1, piece.y0, piece.y1) >= 0.6 * Math.min(row.y1 - row.y0, piece.y1 - piece.y0)
        && row.words.every((word) => piece.words.every((other) => overlap(word.x0, word.x1, other.x0, other.x1) <= 1)));
      const row = rows[at];
      if (row) rows[at] = rowOf(part, [...row.words, ...piece.words]);
      else rows.push(piece);
    }
    return rows.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1);
  });
}
