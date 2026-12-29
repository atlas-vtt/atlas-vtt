import type { BookLine } from '../detect/detectTypes';
import type { BoxPart } from '../textReader/teach/boxes/boxTypes';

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
}

export interface Row {
  readonly part: number;
  readonly words: readonly Word[];
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** A letter of a raw span: its text and its left and right edge. */
export type Glyph = readonly [text: string, x0: number, x1: number];
export type GlyphsOf = (page: number, span: number) => readonly Glyph[] | null;

/** Two letters nearer than this (em) stand in one word, whatever run each was drawn in ("C" + "OOL"). */
const WORD_GAP_EM = 0.13;
const BULLETS = /^[\u2022\u25cf\u25aa\u25a0\u00b7\u2219\u25e6\u2023]$/;

const spanNumber = (id: string): number => Number(id.slice(id.lastIndexOf('s') + 1));

interface Letter extends Look { text: string; x0: number; x1: number; y0: number; y1: number; symbol: boolean }

function lettersOf(line: BookLine, glyphs: GlyphsOf): Letter[] {
  return line.spans.flatMap((span) => {
    const look = { bold: span.bold, italic: span.italic, color: span.color, face: span.face.split('~')[0] ?? '', size: span.size, y0: span.bbox[1], y1: span.bbox[3], symbol: span.symbol };
    const own = span.raw.map((id) => glyphs(line.page, spanNumber(id)));
    if (own.every((each) => each !== null)) return own.flatMap((each) => (each ?? []).filter(([text]) => text !== '').map(([text, x0, x1]) => ({ ...look, text, x0, x1 })));
    const width = (span.bbox[2] - span.bbox[0]) / Math.max(1, span.text.length);
    return [...span.text].map((text, at) => ({ ...look, text, x0: span.bbox[0] + at * width, x1: span.bbox[0] + (at + 1) * width }));
  });
}

function wordsOf(line: BookLine, glyphs: GlyphsOf): Word[] {
  const out: Word[] = [];
  let open: Letter[] = [];
  let spaced = true;
  const close = (): void => {
    const first = open[0];
    if (first) {
      // A word drawn in several runs (small capitals, a raised letter) has the look of most of it.
      const most = [...open].sort((a, b) => open.filter((each) => each.size === b.size).length - open.filter((each) => each.size === a.size).length || b.size - a.size)[0] ?? first;
      out.push({
        text: open.map((letter) => letter.text).join('').normalize('NFKC').replace(/[\p{Cc}\u00ad]/gu, ''), bold: most.bold, italic: most.italic, color: most.color, face: most.face, size: Math.max(...open.map((letter) => letter.size)),
        x0: Math.min(...open.map((letter) => letter.x0)), x1: Math.max(...open.map((letter) => letter.x1)), y0: Math.min(...open.map((letter) => letter.y0)), y1: Math.max(...open.map((letter) => letter.y1)),
        page: line.page, line: line.index, symbol: open.every((letter) => letter.symbol), spaced, hyphen: null,
      });
      spaced = false;
    }
    open = [];
  };
  for (const letter of lettersOf(line, glyphs)) {
    if (/^\s*$/.test(letter.text)) {
      close();
      spaced = true;
      continue;
    }
    const last = open.at(-1);
    const apart = last !== undefined && (letter.x0 - last.x1 > WORD_GAP_EM * Math.min(last.size, letter.size) || letter.x1 < last.x0 || last.symbol !== letter.symbol || BULLETS.test(letter.text) || BULLETS.test(last.text)
      || (last.bold !== letter.bold && last.size === letter.size && /[\p{L}\p{N}]/u.test(letter.text) && !/\p{L}/u.test(last.text)));
    if (apart) close();
    open.push(letter);
  }
  close();
  const last = out.at(-1);
  if (last && line.endHyphen && last.text.endsWith('-')) out[out.length - 1] = { ...last, hyphen: line.endHyphen === 'join' ? 'join' : 'keep' };
  return out.filter((word) => word.text !== '');
}

/** A raised letter or a sign drawn on a line of its own ("5" + "th" + ")") closes up with the word it touches. */
function closedUp(words: readonly Word[]): Word[] {
  const out: Word[] = [];
  for (const word of words) {
    const last = out.at(-1);
    if (last && last.line !== word.line && !last.symbol && !word.symbol && word.x0 - last.x1 < WORD_GAP_EM * Math.min(last.size, word.size) && word.x0 - last.x1 > -0.3 * word.size) out[out.length - 1] = { ...last, text: last.text + word.text, x1: word.x1, y0: Math.min(last.y0, word.y0), y1: Math.max(last.y1, word.y1), size: Math.max(last.size, word.size), line: Math.max(last.line, word.line) };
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

/** The frame's rows, top to bottom, part by part: the words of one height side by side, however the page's own layout had cut them. */
export function frameRows(lines: readonly BookLine[], parts: readonly BoxPart[], glyphs: GlyphsOf): Row[] {
  const taken = new Set<string>();
  return parts.flatMap(({ page, rect }, part) => {
    const pieces: Row[] = [];
    for (const line of lines) {
      if (line.page !== page || line.bbox[3] < rect[1] || line.bbox[1] > rect[3]) continue;
      const words = wordsOf(line, glyphs).filter((word) => {
        const x = (word.x0 + word.x1) / 2;
        const y = (word.y0 + word.y1) / 2;
        const key = `${page}:${word.text}:${Math.round(word.x0)}:${Math.round(word.y0)}`;
        if (x < rect[0] || x > rect[2] || y < rect[1] || y > rect[3] || taken.has(key)) return false;
        taken.add(key);
        return true;
      });
      if (words.length > 0) pieces.push(rowOf(part, words));
    }
    pieces.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1 || a.x0 - b.x0);
    const rows: Row[] = [];
    for (const piece of pieces) {
      const at = rows.findLastIndex((row) => overlap(row.y0, row.y1, piece.y0, piece.y1) >= 0.6 * Math.min(row.y1 - row.y0, piece.y1 - piece.y0)
        && row.words.every((word) => piece.words.every((other) => overlap(word.x0, word.x1, other.x0, other.x1) <= 1)));
      const row = rows[at];
      if (row) rows[at] = rowOf(part, [...row.words, ...piece.words]);
      else rows.push(piece);
    }
    return rows.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1);
  });
}
