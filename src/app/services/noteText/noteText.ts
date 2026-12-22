import { hiddenIn } from './hiddenSpans';
import { withoutLinesOf } from './lastLook';

/** A text with each line break as `\n`: what reads a note's lines knows no other. */
const normal = (text: string): string => text.replace(/\r\n?/g, '\n');

/** The parts of a text between `start` and `end` that are hidden, or that are not. */
function partsOf(text: string, hidden: Uint8Array, start: number, end: number, which: 0 | 1): string[] {
  const parts: string[] = [];
  for (let at = start; at < end;) {
    const next = hidden.indexOf(hidden[at] === 1 ? 0 : 1, at);
    const to = next < 0 || next > end ? end : next;
    if (hidden[at] === which) parts.push(text.slice(at, to));
    at = to;
  }
  return parts;
}

/** A hidden line this long is a sentence of the GM's; a shorter one may be a name that stands in a line for players too. */
const TELLING = 20;

/** The lines of what is hidden, without the marks around them. */
const hiddenLines = (parts: readonly string[]): string[] => parts.flatMap((part) => part.split('\n'))
  .map((line) => line.replace(/^(?:%%|<!--|\s)+|(?:%%|-->|\s)+$/g, '')).filter((line) => line.length >= TELLING);

const shownOf = (text: string, hidden: Uint8Array, start: number, end: number): string => (
  withoutLinesOf(partsOf(text, hidden, start, end, 0).join(''), hiddenLines(partsOf(text, hidden, 0, text.length, 1))).trim()
);

/**
 * The part of a note from `start` to `end` that players may read: without the GM's comments and the
 * blocks plugins read, found in the whole note from `from` (past its properties), since one may open
 * before the part or close after it. Null where the line the part stands under is itself hidden.
 */
export function noteTextForPlayers(content: string, from: number, start: number, end: number): string | null {
  const text = normal(content);
  const [bodyStart, partStart, partEnd] = [from, start, end].map((at) => normal(content.slice(0, at)).length) as [number, number, number];
  const hidden = hiddenIn(text, bodyStart);
  const heading = text.lastIndexOf('\n', partStart - 1) + 1;
  return partStart > bodyStart && hidden[heading] === 1 ? null : shownOf(text, hidden, partStart, partEnd);
}

/** A text of a note's (a property, an item's description) without the comments the GM wrote for themselves, trimmed. */
export function withoutComments(written: string): string {
  const text = normal(written);
  return shownOf(text, hiddenIn(text, 0, false), 0, text.length);
}
