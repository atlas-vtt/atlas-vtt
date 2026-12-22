import { hiddenIn } from './hiddenSpans';

const shownOf = (text: string, hidden: Uint8Array, start: number, end: number): string => {
  let shown = '';
  for (let at = start; at < end;) {
    const next = hidden.indexOf(hidden[at] === 1 ? 0 : 1, at);
    const to = next < 0 || next > end ? end : next;
    if (hidden[at] === 0) shown += text.slice(at, to);
    at = to;
  }
  return shown.trim();
};

/**
 * The part of a note from `start` to `end` that players may read: without the GM's comments and the
 * blocks plugins read, found in the whole note from `from` (past its properties), since one may open
 * before the part or close after it. Null where the line the part stands under is itself hidden.
 */
export function noteTextForPlayers(content: string, from: number, start: number, end: number): string | null {
  const hidden = hiddenIn(content, from);
  const heading = content.lastIndexOf('\n', start - 1) + 1;
  return start > from && hidden[heading] === 1 ? null : shownOf(content, hidden, start, end);
}

/** A text of a note's (a property, an item's description) without the comments the GM wrote for themselves, trimmed. */
export function withoutComments(text: string): string {
  return shownOf(text, hiddenIn(text, 0, false), 0, text.length);
}
