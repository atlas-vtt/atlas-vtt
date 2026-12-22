import { blockEnd, codeSpanEnd, fenceAt, noteLines } from './noteLines';

/** Marks what of a text stands in code, in a line or between fences. */
export function codeIn(text: string): Uint8Array {
  const code = new Uint8Array(text.length);
  const lines = noteLines(text);
  for (let index = 0; index < lines.length;) {
    const fenced = fenceAt(text, lines, index);
    if (fenced !== null) code.fill(1, fenced.fence.from, fenced.fence.to);
    const next = fenced?.next ?? blockEnd(text, lines, index);
    const end = fenced === null ? lines[next - 1]?.to ?? text.length : 0;
    for (let at = text.indexOf('`', lines[index]?.at ?? end); at >= 0 && at < end;) {
      const escaped = (/\\*$/.exec(text.slice(Math.max(0, at - 50), at))?.[0].length ?? 0) % 2 === 1;
      const span = escaped ? { marks: 1, end: null } : codeSpanEnd(text, at, end);
      if (span.end !== null) code.fill(1, at, span.end);
      at = text.indexOf('`', span.end ?? at + span.marks);
    }
    index = next;
  }
  return code;
}
