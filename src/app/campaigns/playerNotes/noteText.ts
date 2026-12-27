import { linkAddressTarget } from '../../services/noteLinkTargets';

/** A piece of a line with its emphasis. */
export interface NotePiece {
  readonly text: string;
  readonly strong?: boolean;
  readonly em?: boolean;
  readonly strike?: boolean;
  /** Its text as written: nothing in it is read. */
  readonly code?: boolean;
  /** What a link names, where the piece is a link's words. */
  readonly link?: string;
}

/** A line of a player's note with its form. */
export interface NoteLine {
  readonly kind: 'heading' | 'bullet' | 'number' | 'task' | 'para';
  /** A heading's level, a numbered item's number, 1 for a task that is ticked; 0 otherwise. */
  readonly rank: number;
  /** How many lists the one it stands in lies under. */
  readonly depth: number;
  /** Blank lines stand above it. */
  readonly parted: boolean;
  readonly pieces: readonly NotePiece[];
}

type Style = Pick<NotePiece, 'strong' | 'em' | 'strike'>;

interface Emphasis {
  readonly pattern: RegExp;
  readonly marks: number;
  readonly style: Style;
}

interface Whole {
  readonly from: number;
  readonly to: number;
  /** None for a tag: it goes, and the words around it stay. */
  readonly piece: NotePiece | null;
}

/** What emphasis neither opens nor closes in: code, `[[links]]`, Markdown links and the HTML tags a text is styled with. */
const WHOLE = /(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)|!?\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]|(?<!!)\[([^[\]\n]+)\]\(([^()\n]+)\)|<\/?(?:a|abbr|b|big|br|center|cite|del|div|em|font|hr|i|ins|kbd|mark|p|q|s|samp|small|span|strike|strong|sub|sup|u|var|wbr)(?:\s[^<>]*)?\/?>/gi;

/** Emphasis as Obsidian reads it within a line; an underscore only between words, never inside one. */
const EMPHASIS: readonly Emphasis[] = [
  { pattern: /(\*\*\*|___)(?!\s)(.+?)(?<!\s)\1/, marks: 3, style: { strong: true, em: true } },
  { pattern: /(\*\*|__)(?!\s)(.+?)(?<!\s)\1/, marks: 2, style: { strong: true } },
  { pattern: /~~(?!\s)(.+?)(?<!\s)~~/, marks: 2, style: { strike: true } },
  { pattern: /\*(?![\s*])(.+?)(?<![\s*])\*/, marks: 1, style: { em: true } },
  { pattern: /(?<![\p{L}\p{N}_])_(?![\s_])(.+?)(?<![\s_])_(?![\p{L}\p{N}_])/u, marks: 1, style: { em: true } },
];

function wholesOf(line: string): Whole[] {
  return [...line.matchAll(WHOLE)].flatMap(({ index: from, 0: all, 2: code, 3: named, 4: shown, 5: words, 6: address }): Whole[] => {
    const whole = (piece: NotePiece | null): Whole[] => [{ from, to: from + all.length, piece }];
    if (code !== undefined) return whole({ text: code, code: true });
    if (named !== undefined) return whole({ text: shown?.trim() || named.trim(), link: named.trim() });
    if (words === undefined || address === undefined) return whole(null);
    return whole({ text: words, link: linkAddressTarget(address) ?? address });
  });
}

interface Find {
  readonly rule: Emphasis;
  readonly at: number;
  readonly end: number;
}

function nextOf(rule: Emphasis, text: string, from: number, to: number): Find[] {
  const found = rule.pattern.exec(text.slice(from, to));
  return found === null ? [] : [{ rule, at: from + found.index, end: from + found.index + found[0].length }];
}

/** A line as pieces. Emphasis nests, and is read with every whole masked: `**[[Mill]]**` is a bold link, and a star in code opens nothing. */
function piecesOf(line: string): NotePiece[] {
  const wholes = wholesOf(line);
  const masked = wholes.reduce((text, { from, to }) => text.slice(0, from) + 'x'.repeat(to - from) + text.slice(to), line);
  const pieces: NotePiece[] = [];
  const plain = (from: number, to: number, style: Style): void => {
    let at = from;
    for (const whole of wholes) {
      if (whole.from < from || whole.to > to) continue;
      if (whole.from > at) pieces.push({ text: line.slice(at, whole.from), ...style });
      if (whole.piece !== null) pieces.push({ ...whole.piece, ...style });
      at = whole.to;
    }
    if (to > at) pieces.push({ text: line.slice(at, to), ...style });
  };
  const read = (from: number, to: number, style: Style): void => {
    // Each form's next find is kept until it is passed, and one that finds none is not asked again: looked for anew
    // after every find, a line made of open marks took seconds.
    let ahead = EMPHASIS.flatMap((rule) => nextOf(rule, masked, from, to));
    let at = from;
    while (ahead.length > 0) {
      // The earliest, and at one place the strongest.
      const first = ahead.reduce((best, one) => (one.at < best.at ? one : best));
      plain(at, first.at, style);
      read(first.at + first.rule.marks, first.end - first.rule.marks, { ...style, ...first.rule.style });
      at = first.end;
      ahead = ahead.flatMap((one) => (one.at < at ? nextOf(one.rule, masked, at, to) : one));
    }
    plain(at, to, style);
  };
  read(0, line.length, {});
  return pieces;
}

/** A line's form and its words: a heading, an item of a list, a task's tick; else a line of a paragraph. */
function formOf(line: string): Pick<NoteLine, 'kind' | 'rank'> & { readonly words: string } {
  const heading = /^(#{1,6})\s+(.*)$/.exec(line);
  if (heading !== null) return { kind: 'heading', rank: (heading[1] ?? '').length, words: heading[2] ?? '' };
  const item = /^(?:[-*+]|(\d+)[.)])\s+(?:\[([^\]\n])\]\s+)?(.*)$/.exec(line);
  if (item === null) return { kind: 'para', rank: 0, words: line };
  const [, number, tick, words = ''] = item;
  if (tick !== undefined) return { kind: 'task', rank: tick === ' ' ? 0 : 1, words };
  return number === undefined ? { kind: 'bullet', rank: 0, words } : { kind: 'number', rank: Number(number), words };
}

const indentOf = (line: string): number => (/^\s*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;

/**
 * A player's note as the lines it shows, read as their page reads it: headings, lists, tasks, emphasis, code and
 * links; everything else stays the text it is. A tag that styles is left out. Plain data, never markup: a player's
 * words do nothing in the GM's vault.
 */
export function noteLines(body: string): NoteLine[] {
  const lines: NoteLine[] = [];
  /** The indents of the lists the last line stands in, the outermost first. */
  let lists: number[] = [];
  let parted = false;
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (line !== '') {
      const { words, ...form } = formOf(line);
      const indent = indentOf(raw);
      lists = form.kind === 'heading' || form.kind === 'para' ? [] : [...lists.filter((outer) => outer < indent), indent];
      lines.push({ ...form, depth: Math.max(0, lists.length - 1), parted: parted && lines.length > 0, pieces: piecesOf(words) });
    }
    parted = line === '';
  }
  return lines;
}

/** The words some lines show, without their marks: what a search reads. */
export const wordsOf = (lines: readonly NoteLine[]): string => lines.map(({ pieces }) => pieces.map(({ text }) => text).join('')).join('\n');
