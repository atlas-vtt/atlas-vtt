import type { Word } from './frameWords';
import { keyOf, lineText, MARK, textOf, type Line, type Run } from './printedLines';

/** What in a line can be a label or a name, by how it is set and closed. */

/** A number or dice open a value ("+4", "d6", "2d8"). */
const VALUE = /^[+\-\u2212\u2013]?(\d|d\d)/i;
/** The same, with what books write before a number or in its place. */
export const VALUE_START = /^[+\-\u2212\u2013\u2014(]?(\d|d\d)|^[\u2013\u2014-]$/i;
export const VALUE_END = /[\d)%\u201d.,;:\u2013\u2014\u2212-]$|^[\u2013\u2014-]$/;
/** What stands before a label on its line ends a value: a number, its short unit, a bracket, a separator. */
export const valueEnds = (words: readonly Word[]): boolean => /(\d\S*( \p{L}{1,4}\.?)?|[)%,;:\u201d\u2013\u2014\u2212-])$/u.test(textOf(words.slice(-2)));

/** Words that can be a label or an entry's name: a few, the first with a capital, a number only in brackets or at the end. */
export function nameable(text: string): boolean {
  // "THAC0" is a word with a digit of its own.
  const bare = text.replace(/[.:]$/, '').replace(/\([^()]*\)/g, '').replace(/(\p{Lu}{3,})\d\b/gu, '$1').trim();
  return bare.length > 0 && bare.split(/\s+/).length <= 7 && /^["'\u201c\u2018]?\p{Lu}/u.test(bare) && !/^\S*\d/.test(bare) && (!/\d/.test(bare) || /^[^\d]+\d+\+?$/.test(bare) === /:$/.test(text)) && !/([^\s.]{4,}\.|[;!?])\s/.test(bare);
}

/** Bold, italic or a colour no sentence has. */
function setApart(look: string, prose: ReadonlySet<string>): boolean {
  const [, style = '', color = ''] = look.split('|');
  return style !== '' || ![...prose].some((each) => each.endsWith(`|${color}`));
}

/** A run that looks like a label. */
export interface StyledRun extends Run {
  readonly opens: boolean;
  /** A colon or full stop closes it. */
  readonly closed: boolean;
  /** The whole line is in one look, so only its number parts it from its value. */
  readonly weak: boolean;
  /** It ends at a number inside its look. */
  readonly cut: boolean;
}

/** "Long claws +8", "HP 5": where a run that sets a name and its number in one look comes to the number. */
function numberIn(line: Line, run: Run, from: number): number {
  const { words } = line.row;
  const outside = (index: number): boolean => [...textOf(words.slice(from, index))].reduce((open, char) => open + (char === '(' ? 1 : char === ')' ? -1 : 0), 0) <= 0;
  return words.findIndex((word, index) => {
    if (index <= from || index >= run.to || !outside(index)) return false;
    const before = words[index - 1];
    return VALUE.test(word.text) || (before?.text.endsWith(')') === true && word.x0 - before.x1 > 1.4 * word.size);
  });
}

/** The runs of a line that look like a label: followed by words of another look, or closed by a colon or full stop. */
export function styledRuns(line: Line, prose: ReadonlySet<string>): StyledRun[] {
  const { words } = line.row;
  return line.runs.flatMap((run, at) => {
    if (run.to <= line.start) return [];
    const from = Math.max(run.from, line.start);
    const number = numberIn(line, run, from);
    const to = number > 0 && !prose.has(run.look) && setApart(run.look, prose) && !/^\d+\+?[.:]$/.test(words[number]?.text ?? '') ? number : run.to;
    const text = textOf(words.slice(from, to));
    const next = to < run.to ? run : line.runs[at + 1];
    const closed = /[.:]$/.test(text) || (to === run.to && /^[.:]/.test(next?.text ?? ''));
    if (!next || !nameable(closed && !/[.:]$/.test(text) ? `${text}:` : text)) return [];
    const weak = to < run.to && line.runs.filter((each) => each.to > line.start).length === 1;
    return [{ ...run, from, to, text, key: keyOf(text), opens: from === line.start || MARK.test(words[from - 1]?.text ?? ''), closed, cut: to < run.to, weak }];
  });
}

const COLON = /^(["'\u201c]?\p{Lu}[^.:;!?\u2022]{0,38}?):(?=\s|$)/u;

/** The words before a colon that opens a line, where nothing sets them apart. */
export function colonLead(line: Line): { to: number; text: string } | null {
  const match = COLON.exec(lineText(line));
  // "Climb 6 (+10), Lore: runes 4": what a comma parts from a number before it is a list, its last name no label of the line.
  if (!match?.[1] || match[1].split(' ').length > 5 || /\d[^,]*,/.test(match[1])) return null;
  const { words } = line.row;
  const to = words.findIndex((word, at) => at >= line.start && word.text.endsWith(':')) + 1;
  return to > 0 ? { to, text: match[1] } : null;
}
