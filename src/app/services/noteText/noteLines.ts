/** A line of a note with what it stands in: a quote, a list item, an indent. */
export interface NoteLine {
  /** Where it begins and ends in the note, its line break left out. */
  readonly from: number;
  readonly to: number;
  /** Where its words begin: past quote marks, list marks and blanks. */
  readonly at: number;
  /** How many quotes it begins with. */
  readonly quotes: number;
  /** How far its words stand in past those quotes, its list marks counted as blanks. */
  readonly column: number;
  /** Whether it begins a list item. */
  readonly item: boolean;
  /** Whether a quote begins within its list item or behind an indent: what it stands in is then not told for sure. */
  readonly nested: boolean;
}

/** Quote marks, and the one blank after them that says nothing. */
const QUOTES = /(?:(?: {0,3}>)+ ?)?/y;
const MARKS = /[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$))[ \t]*)*/ym;

const matchAt = (pattern: RegExp, text: string, at: number): string => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? '';
};

/** How wide marks and blanks are, a tab reaching to the next fourth column. */
const widthOf = (marks: string): number => [...marks].reduce((width, mark) => (mark === '\t' ? width + 4 - width % 4 : width + 1), 0);

function lineOf(text: string, from: number, to: number): NoteLine {
  const quotes = matchAt(QUOTES, text, from);
  const marks = matchAt(MARKS, text, from + quotes.length);
  return { from, to, at: from + quotes.length + marks.length, quotes: quotes.replace(/ /g, '').length, column: widthOf(marks), item: /[^ \t>]/.test(marks), nested: marks.includes('>') };
}

/** The lines of a note, its line breaks in their normal form (`noteTextForPlayers`), from `start` on. */
export function noteLines(text: string, start = 0): NoteLine[] {
  const lines: NoteLine[] = [];
  for (let from = start; from <= text.length;) {
    const next = text.indexOf('\n', from);
    const to = next < 0 ? text.length : next;
    lines.push(lineOf(text, from, to));
    from = to + 1;
  }
  return lines;
}

/** Whether a line holds nothing, quote marks aside. */
export const isBlank = (line: NoteLine): boolean => line.at >= line.to && !line.item;

/** How far the words of `line` stand in past the quotes `own` begins with; null where it does not stand in all that `own` stands in, so that it ends what began there. */
export function columnWithin(text: string, own: NoteLine, line: NoteLine): number | null {
  let at = line.from;
  if (own.quotes > 0) {
    const marks = new RegExp(`(?: {0,3}>){${own.quotes}} ?`, 'y');
    if (matchAt(marks, text, at) === '') return null;
    at = marks.lastIndex;
  }
  const blanks = matchAt(/[ \t]*/y, text, at);
  if (at + blanks.length >= line.to) return own.column;
  const column = widthOf(blanks);
  return column < own.column ? null : column;
}
