import type { Row, Word } from './frameWords';
import type { TableCells } from './headedTables';

/**
 * Numbers counting up down the left of a text ("1  Brawl. \u2026", "2-3  Hangover. \u2026"): each stands beside one entry, at its
 * first line or at its middle, so an entry is what is nearest to its number.
 */

export interface NumberedList { readonly at: number; readonly rows: number; readonly cells: readonly TableCells[] }

interface Numbered { readonly row: number; readonly word: Word; readonly first: number; readonly last: number }

function numberAt(row: Row, index: number): Numbered | null {
  const [word, next] = row.words;
  const said = /^(\d{1,3})(?:[-\u2013](\d{1,3}))?[.)]?$/.exec(word?.text ?? '');
  if (!word || !said || (next && next.x0 - word.x1 < 0.6 * word.size)) return null;
  return { row: index, word, first: Number(said[1]), last: Number(said[2] ?? said[1]) };
}

/** The longest run of numbers from `from` on that count up in one column. */
function countedFrom(numbers: readonly Numbered[], from: number): Numbered[] {
  const [start] = numbers.slice(from);
  const run = start ? [start] : [];
  for (const each of numbers.slice(from + 1)) {
    const before = run.at(-1);
    const middle = ({ x0, x1 }: Word): number => (x0 + x1) / 2;
    if (!before || each.first !== before.last + 1 || Math.abs(middle(each.word) - middle(before.word)) > before.word.size) break;
    run.push(each);
  }
  return run;
}

const middleOf = (word: Pick<Word, 'y0' | 'y1'>): number => (word.y0 + word.y1) / 2;

/** The lines of the text cut where they stand further apart than inside an entry, as many pieces as there are numbers; else each line goes to the last number over it. */
function entriesFor(run: readonly Numbered[], lines: readonly (readonly Word[])[]): Word[][] | null {
  const beginsBeside = run.every(({ word }) => lines.some((line) => Math.abs(middleOf(line[0] as Word) - middleOf(word)) < 0.4 * word.size));
  const entries = run.map((): Word[] => []);
  const gaps = lines.slice(1).map((line, at) => (line[0]?.y0 ?? 0) - (lines[at]?.[0]?.y1 ?? 0));
  const wide = [...gaps].sort((a, b) => b - a)[run.length - 2] ?? Infinity;
  const inner = [...gaps].sort((a, b) => b - a)[run.length - 1] ?? -Infinity;
  if (wide > inner + 0.15 * (run[0]?.word.size ?? 9)) {
    let at = 0;
    lines.forEach((line, index) => {
      if (index > 0 && (gaps[index - 1] ?? 0) >= wide) at++;
      entries[at]?.push(...line);
    });
    const beside = run.every(({ word }, index) => (entries[index]?.[0]?.y0 ?? Infinity) < middleOf(word) && (entries[index]?.at(-1)?.y1 ?? -Infinity) > middleOf(word));
    return beside ? entries : null;
  }
  if (!beginsBeside) return null;
  for (const line of lines) {
    const own = run.findLastIndex(({ word }) => middleOf(word) <= middleOf(line[0] as Word) + 0.4 * word.size);
    if (own < 0) return null;
    entries[own]?.push(...line);
  }
  return entries;
}

export function numberedListIn(rows: readonly Row[]): NumberedList | null {
  const numbers = rows.flatMap((row, at) => numberAt(row, at) ?? []);
  for (const from of numbers.keys()) {
    const run = countedFrom(numbers, from);
    const [first, last] = [run[0], run.at(-1)];
    if (run.length < 3 || !first || !last) continue;
    const edge = Math.max(...run.map(({ word }) => word.x1));
    const inText = (row: Row | undefined): boolean => row !== undefined && row.part === rows[first.row]?.part && (row.words[0]?.x0 ?? 0) > edge;
    let [at, to] = [first.row, last.row];
    // A number at the middle of its entry has lines of it above and below.
    while (inText(rows[at - 1]) && (rows[at]?.y0 ?? 0) - (rows[at - 1]?.y1 ?? 0) < 0.4 * first.word.size) at--;
    while (inText(rows[to + 1]) && (rows[to + 1]?.y0 ?? 0) - (rows[to]?.y1 ?? 0) < 0.4 * last.word.size) to++;
    const own = rows.slice(at, to + 1);
    const counting = new Set(run.map(({ word }) => word));
    const lines = own.map((row) => row.words.filter((word) => !counting.has(word))).filter((line) => line.length > 0);
    if (lines.length < run.length || lines.some((line) => (line[0]?.x0 ?? 0) < edge)) continue;
    const entries = entriesFor(run, lines);
    if (entries?.every((entry) => entry.length >= 2)) return { at, rows: own.length, cells: run.map(({ word }, index) => ({ label: [], value: [word, ...(entries[index] ?? [])], sure: true })) };
  }
  return null;
}
