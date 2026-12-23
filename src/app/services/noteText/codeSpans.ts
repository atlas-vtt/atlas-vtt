import { fencesOf } from './fences';
import { isBlank, noteLines } from './noteLines';

/** The end of the code span whose backticks begin at `at`, before `end`; null where none closes it. */
function codeSpanEnd(text: string, at: number, end: number): { readonly marks: number; readonly end: number | null } {
  let marks = 1;
  while (text[at + marks] === '`') marks += 1;
  for (let next = text.indexOf('`', at + marks); next >= 0 && next < end;) {
    let run = 1;
    while (text[next + run] === '`') run += 1;
    if (run === marks) return { marks, end: next + run };
    next = text.indexOf('`', next + run);
  }
  return { marks, end: null };
}

/** Marks what of a text from `start` on stands in code, in a line or between fences, as a page draws it: a fence nothing ends goes on to the end. */
export function codeIn(text: string, start = 0): Uint8Array {
  const code = new Uint8Array(text.length);
  const lines = noteLines(text, start);
  const { all, torn } = fencesOf(text, lines);
  for (const { from, to } of all) code.fill(1, from, to);
  if (torn < text.length) code.fill(1, torn);
  for (let index = 0; index < lines.length; index += 1) {
    const from = lines[index]?.at ?? text.length;
    let end = from;
    for (let line = lines[index]; line !== undefined && !isBlank(line) && code[line.at] !== 1; line = lines[index += 1]) end = line.to;
    for (let at = text.indexOf('`', from); at >= 0 && at < end;) {
      const escaped = (/\\*$/.exec(text.slice(Math.max(0, at - 50), at))?.[0].length ?? 0) % 2 === 1;
      const span = escaped ? { marks: 1, end: null } : codeSpanEnd(text, at, end);
      if (span.end !== null) code.fill(1, at, span.end);
      at = text.indexOf('`', span.end ?? at + span.marks);
    }
  }
  return code;
}
