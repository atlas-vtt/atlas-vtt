import type { Row, Word } from './frameWords';

/** Printed lines as the reading sees them: runs of one look, the space over them, and whether they go on from the line above. */

export interface Run {
  /** Word indices of the line, the end not included. */
  readonly from: number;
  readonly to: number;
  readonly look: string;
  readonly text: string;
  readonly key: string;
}

export interface Line {
  readonly row: Row;
  readonly runs: readonly Run[];
  /** First word that is no bullet. */
  readonly start: number;
  readonly bullet: boolean;
  /** More space above it than between the lines of a wrapped text. */
  readonly apart: boolean;
  /** Space above it, in heights of its own; 0 for the first line of a flow. */
  readonly gap: number;
  readonly first: boolean;
  /** The line above ran out of room, so this one goes on with it. */
  readonly wrapped: boolean;
}

export const MARK = /^[\u2022\u25cf\u25aa\u25a0\u00b7\u2219\u25e6\u2023*\u00bb|]$/;

export const keyOf = (text: string): string => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}#]+/gu, ' ').trim();
export const textOf = (words: readonly Word[]): string => words.reduce((text, word, at) => {
  const before = words[at - 1];
  if (!before) return word.text;
  if (before.hyphen === 'join') return text.replace(/-$/, '') + word.text;
  const touching = !word.spaced && before.line === word.line && word.x0 - before.x1 < 0.13 * Math.min(word.size, before.size);
  return `${text}${before.hyphen === 'keep' || touching ? '' : ' '}${word.text}`;
}, '');

/** From this gap on (em) two words of a line stand in cells of their own. */
const CELL_GAP_EM = 1.2;
/** The space between two cells on a sheet: wide spaces, which it does not close up, few enough for a row of numbers to stay on one line. */
const CELL_SPACE = '\u2003';
const MOST_SPACES = 3;

const isCell = (word: Word, before: Word): boolean => before.hyphen === null && word.x0 - before.x1 > CELL_GAP_EM * Math.min(word.size, before.size);

/** The words of one printed line, cut where its cells stand apart. */
export function cellsOf(words: readonly Word[]): Word[][] {
  const cells: Word[][] = [];
  words.forEach((word, at) => {
    const before = words[at - 1];
    if (before && !isCell(word, before)) cells.at(-1)?.push(word);
    else cells.push([word]);
  });
  return cells;
}

/** A line as it is printed: cells far apart stay apart, the further the wider, as far as a sheet has room. */
export function printedText(words: readonly Word[]): string {
  return cellsOf(words).reduce((text, cell, at, cells) => {
    const [last, first] = [cells[at - 1]?.at(-1), cell[0]];
    if (!last || !first) return textOf(cell);
    const wide = Math.min(MOST_SPACES, Math.max(1, Math.round((first.x0 - last.x1) / (4 * first.size))));
    return `${text}${CELL_SPACE.repeat(wide)}${textOf(cell)}`;
  }, '');
}

export const lookOf = (word: Word): string => `${word.face}|${word.bold ? 'b' : ''}${word.italic ? 'i' : ''}|${word.color}`;

function runsOf(words: readonly Word[]): Run[] {
  const runs: { from: number; to: number; look: string }[] = [];
  words.forEach((word, at) => {
    const last = runs.at(-1);
    const before = words[at - 1];
    const look = /^[\p{P}\p{S}]+$/u.test(word.text) && !/^[\u2013\u2014-]$/.test(word.text) && last ? last.look : lookOf(word);
    // "Hail of Stones": the small words between small capitals are set smaller still.
    const between = before !== undefined && /^\p{Ll}{1,3}$/u.test((before.size < word.size ? before : word).text);
    const sized = before && !between && Math.max(before.size, word.size) > 1.3 * Math.min(before.size, word.size) && /[\p{L}\p{N}]/u.test(word.text);
    if (last && last.look === look && !sized && !MARK.test(word.text) && !(before && MARK.test(before.text))) last.to = at + 1;
    else runs.push({ from: at, to: at + 1, look });
  });
  return runs.map((run) => {
    const text = textOf(words.slice(run.from, run.to));
    return { ...run, text, key: keyOf(text) };
  });
}

/** The lines of a flow of rows, each with its runs and how it follows the one above. */
export function linesOf(rows: readonly Row[], right = Math.max(...rows.map((row) => row.x1))): Line[] {
  const lines = rows.map((row, at) => {
    const before = rows[at - 1];
    const height = row.y1 - row.y0;
    const gap = before && before.part === row.part ? Math.max(0, row.y0 - before.y1) / height : before ? 1 : 0;
    const start = Math.max(0, row.words.findIndex((word) => !word.symbol && !MARK.test(word.text)));
    const lead = row.words[start];
    const wrapped = before !== undefined && lead !== undefined && before.part === row.part && before.x1 + 0.25 * lead.size + (lead.x1 - lead.x0) > right;
    return { row, runs: runsOf(row.words), start, bullet: start > 0, gap, first: before === undefined, wrapped };
  });
  const within = lines.filter((line) => line.wrapped).map((line) => line.gap).sort((a, b) => a - b);
  const usual = within[Math.floor(within.length / 2)] ?? Math.min(...lines.slice(1).map((line) => line.gap), 0.35);
  return lines.map((line) => ({ ...line, apart: line.gap > usual + 0.2 }));
}

export const lineText = (line: Line): string => textOf(line.row.words.slice(line.start));
export const endsSentence = (text: string): boolean => /[.!?:;)\]"\u201d\u2019]$/.test(text.trim());

/** The look a line begins in, its bullet passed over. */
export const firstLook = (line: Line | undefined): string | undefined => line?.runs.find((run) => run.to > line.start)?.look;

/** The one look a line is set in, or null where it has several. */
export function wholeLook(line: Line): string | null {
  const own = line.runs.filter((run) => run.to > line.start && /[\p{L}\p{N}]/u.test(run.text));
  return own.length > 0 && own.every((run) => run.look === own[0]?.look) ? own[0]?.look ?? null : null;
}

/** The size of a line's largest word. */
export const sizeOf = (line: Line): number => Math.max(...line.row.words.filter((word) => /\p{L}/u.test(word.text)).map((word) => word.size), 0);

/** Lines that go on with each other in one look, as a string of values wraps: up to a full stop, a gap or other print. */
export function stringsOf(lines: readonly Line[]): Line[][] {
  const out: Line[][] = [];
  for (const line of lines) {
    const last = out.at(-1)?.at(-1);
    const goesOn = last !== undefined && !line.first && !line.apart && !line.bullet && last.runs.at(-1)?.look === firstLook(line) && !/[.:]$/.test(lineText(last));
    if (goesOn) out.at(-1)?.push(line);
    else out.push([line]);
  }
  return out;
}
