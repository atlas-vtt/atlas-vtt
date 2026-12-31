import { rowOf, type Row, type Word } from './frameWords';
import { MARK } from './printedLines';

/** Bullets and icons among the words: what a symbol font draws has a letter's code and no letter's meaning. */

/** Stands where the page has an icon inside a line, so the words around it do not close up. */
export const ICON = '\u25c6';
/** Codes no font shares: whatever is drawn there, it is no letter. */
const PRIVATE = /^[\ue000-\uf8ff]+$/;

/** Fonts that draw nothing but single letters, again and again: their letters are pictures. Letters in a row are a word set wide. */
function iconFaces(rows: readonly (readonly Row[])[]): Set<string> {
  const faces = new Map<string, { letters: boolean; count: number }>();
  for (const { words } of rows.flat()) words.forEach((word, at) => {
    const seen = faces.get(word.face) ?? { letters: true, count: 0 };
    const alone = /^[^\d\p{P}]$/u.test(word.text) && words[at - 1]?.face !== word.face;
    faces.set(word.face, { letters: seen.letters && alone, count: seen.count + 1 });
  });
  return new Set([...faces].filter(([, { letters, count }]) => letters && count >= 3).map(([face]) => face));
}

/** Signs a text begins with or counts with; any other that opens line after line is the book's bullet. */
const TEXT_SIGN = /[\p{L}\p{N}\p{Pd}\p{Ps}\p{Pi}\p{Sc}"'\u00bf\u00a1+\u2212\u2020\u2021#%&=<>~/\\.\u2026]/u;

/** Signs that stand nowhere but before a line, three times or more. */
function lineSigns(rows: readonly (readonly Row[])[]): Set<string> {
  const seen = new Map<string, { opens: number; all: number }>();
  for (const { words } of rows.flat()) words.forEach((word, at) => {
    if ([...word.text].length !== 1 || TEXT_SIGN.test(word.text)) return;
    const own = seen.get(word.text) ?? { opens: 0, all: 0 };
    seen.set(word.text, { opens: own.opens + Number(at === 0), all: own.all + 1 });
  });
  return new Set([...seen].filter(([, { opens, all }]) => all >= 3 && opens === all).map(([sign]) => sign));
}

const isMark = (word: Word): boolean => word.symbol || MARK.test(word.text) || /^[\p{So}\p{Co}]+$/u.test(word.text);

/** A mark before a line stands right before its first word, however far off it is set, so its column is none. */
function drawnUp(row: Row): Row {
  const first = row.words.findIndex((word) => !isMark(word));
  const lead = row.words[first];
  if (first <= 0 || !lead) return row;
  let right = lead.x0 - 0.2 * lead.size;
  const marks = row.words.slice(0, first).reverse().map((word) => {
    const width = Math.min(word.x1 - word.x0, word.size);
    const placed = word.x1 > right || right - word.x1 > 0.4 * lead.size ? { ...word, x0: right - width, x1: right } : word;
    right = placed.x0 - 0.2 * lead.size;
    return placed;
  }).reverse();
  return { ...rowOf(row.part, row.words), x0: marks[0]?.x0 ?? row.x0, words: [...marks, ...row.words.slice(first)] };
}

/** The rows with their icons known as such, and without the rows that hold nothing else. */
export function withMarks(rows: readonly (readonly Row[])[]): Row[][] {
  const icons = iconFaces(rows);
  const signs = lineSigns(rows);
  const drawn = (word: Word): Word => (icons.has(word.face) || signs.has(word.text) || PRIVATE.test(word.text) ? { ...word, text: ICON, symbol: true } : word);
  return rows.map((own) => own.map((row) => ({ ...row, words: row.words.map(drawn) })).filter((row) => row.words.some((word) => !isMark(word))).map(drawnUp));
}
