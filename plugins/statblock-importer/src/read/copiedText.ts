import type { ReaderLine, ReaderPage } from './readerTypes';

/**
 * A page's selected characters as text to paste: paragraphs, not lines. Pure.
 *
 * Between two lines of the selection, in its own order:
 * - a tab where the next line stands on the same row to the right (a table's cell kept as a line of its own);
 * - a blank line where a paragraph ends: the next line stands lower than the lines' leading by over half a line, or is
 *   indented by over a character's height after a line that ends short;
 * - a line break where the next line begins a list item (a bullet, or a number or letter with "." or ")"), and before
 *   and after a line set in columns (a table's row, a stat line: see the tab below);
 * - nothing where the line ends in a hyphen after a letter and the next begins with a small letter (a word broken at the
 *   line's end); the hyphen stays, and no space is put, where the next begins with a capital or a digit (a compound);
 * - a line break where the line ends short: the next line's first word would have fitted after it within the
 *   right edge of its column, read off the page's lines (a table's row, a stat line, a heading, a paragraph's last line);
 * - else a space.
 * Within a line, ligatures are taken apart (a space between one and a small letter dropped where the glyph was drawn
 * wider than its letters, or where the space's box lies within the glyph before it), odd spaces made plain, zero-width marks and soft hyphens dropped, and a gap
 * between two characters wider than two characters' height (a table's column) becomes a tab.
 */

const LIGATURES: Readonly<Record<string, string>> = { '\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl', '\ufb05': 'st', '\ufb06': 'st' };
const ODD_SPACE = /[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g;
const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff\u00ad]/g;
/** A list item's mark at a line's start. */
const LIST_ITEM = /^\s*(?:[\u2022\u25cf\u25aa\u25a0\u25e6\u2023\u2219\u00b7*\u2013\u2014-]|\(?(?:\d{1,3}|[a-zA-Z])[.)])\s/u;
const BROKEN_WORD = /\p{L}-$/u;
const SMALL_LETTER = /^\p{Ll}/u;

/** Lines a column needs before a line in it can be seen to end short. */
const LEAST_COLUMN = 3;

/** One line's part in the selection: its text and the boxes of its characters. */
interface Piece {
  readonly text: string;
  readonly boxes: readonly number[];
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function pieceOf(line: ReaderLine, start: number, end: number): Piece | null {
  const boxes = line.boxes.slice(start * 4, end * 4);
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let at = 0; at + 3 < boxes.length; at += 4) {
    if (/\s/.test(line.text[start + at / 4] ?? ' ')) continue;
    left = Math.min(left, boxes[at] ?? left);
    top = Math.min(top, boxes[at + 1] ?? top);
    right = Math.max(right, boxes[at + 2] ?? right);
    bottom = Math.max(bottom, boxes[at + 3] ?? bottom);
  }
  return Number.isFinite(left) ? { text: line.text.slice(start, end), boxes, left, right, top, bottom } : null;
}

/** A line's text made plain, a tab where its characters stand a column apart. */
function plainLine(piece: Piece, size: number): string {
  let out = '';
  let lastRight: number | null = null;
  const chars = [...piece.text];
  chars.forEach((char, at) => {
    const x0 = piece.boxes[at * 4] ?? 0;
    const x1 = piece.boxes[at * 4 + 2] ?? 0;
    // A ligature's glyph drawn wider than its letters reads as a space after it, inside the word ("di\ufb03 culty"); a
    // space whose box lies within the glyph before it is no gap on the page ("diffi culty", its letters in one box).
    const inside = lastRight !== null && x1 <= lastRight + 0.01;
    const next = chars.slice(at + 1).find((each) => !/\s/.test(each)) ?? '';
    if (/\s/.test(char) && SMALL_LETTER.test(next) && (LIGATURES[chars[at - 1] ?? ''] !== undefined || inside)) return;
    if (/\s/.test(char)) {
      if (!out.endsWith(' ') && !out.endsWith('\t')) out += ' ';
      return;
    }
    if (lastRight !== null && x0 - lastRight > size * 2) out = `${out.trimEnd()}\t`;
    out += LIGATURES[char] ?? char;
    lastRight = x1;
  });
  // A soft hyphen ending the line marks a word broken there, as a hyphen does.
  return out.replace(/\u00ad$/, '-').replace(ODD_SPACE, ' ').replace(ZERO_WIDTH, '').replace(/ {2,}/g, ' ').trim();
}

/** The width of a line's first word, from its characters' boxes. */
function firstWordWidth(piece: Piece): number {
  const start = piece.text.search(/\S/);
  if (start < 0) return 0;
  const length = piece.text.slice(start).search(/\s/);
  const end = start + (length < 0 ? piece.text.length - start : length) - 1;
  return (piece.boxes[end * 4 + 2] ?? 0) - (piece.boxes[start * 4] ?? 0);
}

/** The last line of the text so far. */
function lastLine(text: string): string {
  return text.slice(text.lastIndexOf('\n') + 1);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** The page's characters `from` to `to` (the end left out) as text to paste. */
export function copiedText(page: Pick<ReaderPage, 'lines'>, from: number, to: number): string {
  const pieces = page.lines.flatMap((line) => {
    const start = Math.max(from, line.first) - line.first;
    const end = Math.min(to, line.first + line.text.length) - line.first;
    const piece = end > start ? pieceOf(line, start, end) : null;
    return piece ? [piece] : [];
  });
  if (pieces.length === 0) return '';
  const size = median(pieces.map((piece) => piece.bottom - piece.top));
  const steps = pieces.slice(1).map((piece, at) => piece.top - (pieces[at]?.top ?? piece.top)).filter((step) => step > 0);
  const leading = steps.length > 0 ? median(steps) : size * 1.2;
  // The right edge of the column each piece stands in: where most of the page's lines that begin where it begins end (a
  // heading across the columns is one of few); a column of fewer lines than `LEAST_COLUMN` shows no edge to end short of.
  const edgeOf = (piece: Piece): number => {
    const rights = page.lines.filter((line) => Math.abs(line.box[0] - piece.left) <= size * 2).map((line) => line.box[2]).sort((a, b) => a - b);
    return rights.length >= LEAST_COLUMN ? (rights[Math.floor(rights.length * 0.8)] ?? -Infinity) : -Infinity;
  };
  let text = plainLine(pieces[0] as Piece, size);
  for (let at = 1; at < pieces.length; at++) {
    const before = pieces[at - 1] as Piece;
    const piece = pieces[at] as Piece;
    const line = plainLine(piece, size);
    // The line broke early on purpose where the next line's first word would have fitted after it.
    const short = edgeOf(before) - before.right > firstWordWidth(piece) + size * 1.5;
    const lower = piece.top - before.top > leading + size * 0.5;
    const indented = piece.left > before.left + size && short;
    // A table's cell the PDF keeps as a line of its own, beside the one before on its row.
    const sameRow = Math.abs(piece.top - before.top) < size * 0.5 && piece.left > before.right;
    if (sameRow) text += `\t${line}`;
    else if (lower || indented) text += `\n\n${line}`;
    else if (LIST_ITEM.test(line) || line.includes('\t') || lastLine(text).includes('\t')) text += `\n${line}`;
    else if (BROKEN_WORD.test(text) && SMALL_LETTER.test(line)) text = `${text.slice(0, -1)}${line}`;
    else if (BROKEN_WORD.test(text)) text += line;
    else if (short) text += `\n${line}`;
    else text += ` ${line}`;
  }
  return text;
}
