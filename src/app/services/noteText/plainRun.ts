import type { Fences } from './fences';
import type { NoteLine } from './noteLines';

/** The box of a task at the beginning of a list item. */
const TASK = /^([ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+)\[[ xX]\](?=[ \t]|$)/;
const WIKI_LINK = /!?\[\[[^[\]<>`\\$|%]+(?:\|[^[\]<>`\\$|%]+)?\]\]/g;
const HTML_COMMENT = /<!--|-->/g;
/** What begins code, an element, an escape, a formula, a link, a footnote, a cell, a fence or an address of the web: each may take in a mark, some of them lines further on. */
const TAKES_IN = /[`<\\$[\]|]|~~~|:\/\/|www\./i;

/** The lines of a note with nothing on them: what goes on from line to line ends there, whatever else stands between. */
export const isEmptyLine = (text: string, line: NoteLine): boolean => text.slice(line.from, line.to).trim() === '';

/** Whether one of the lines from `first` to before `end` is a fence's. */
export function isFenced({ all }: Fences, first: number, end: number): boolean {
  let [low, high] = [0, all.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((all[middle]?.last ?? Infinity) < first) low = middle + 1;
    else high = middle;
  }
  const next = all[low];
  return next !== undefined && next.first < end;
}

/** Whether nothing in the lines from `first` to before `end` can change what a mark among them means. */
export function isPlainRun(text: string, lines: readonly NoteLine[], fences: Fences, first: number, end: number): boolean {
  return !isFenced(fences, first, end)
    && lines.slice(first, end).every((line) => !TAKES_IN.test(text.slice(line.from, line.to).replace(TASK, '$1').replace(WIKI_LINK, ' ').replace(HTML_COMMENT, ' ')));
}
