/** Where the brackets of a text close, by where they open. */
export interface Brackets {
  /** `[` and `]`, one inside the other, within a paragraph; an escaped one is none. */
  readonly single: ReadonlyMap<number, number>;
  /** `[[` and `]]`, one inside the other, within a line. */
  readonly double: ReadonlyMap<number, number>;
}

const LINE_BREAK = /\n(?:[ \t>]*(\n))?/y;

export function bracketsOf(text: string): Brackets {
  const single = new Map<number, number>();
  const double = new Map<number, number>();
  let open: number[] = [];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '\\') at += 1;
    else if (text[at] === '[') open.push(at);
    else if (text[at] === ']') {
      const from = open.pop();
      if (from !== undefined) single.set(from, at);
    } else if (text[at] === '\n') {
      LINE_BREAK.lastIndex = at;
      if (LINE_BREAK.exec(text)?.[1] !== undefined) open = [];
    }
  }
  open = [];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '\n') open = [];
    // Of three brackets the last two open the link
    else if (text.startsWith('[[', at) && text[at + 2] !== '[') open.push(at++);
    else if (text.startsWith(']]', at)) {
      const from = open.pop();
      if (from === undefined) continue;
      double.set(from, at);
      at += 1;
    }
  }
  return { single, double };
}
