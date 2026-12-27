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

interface Whole {
  readonly from: number;
  readonly to: number;
  /** None for a tag: it goes, and the words around it stay. */
  readonly piece: NotePiece | null;
}

/** What emphasis neither opens nor closes in: code, `[[links]]`, Markdown links and HTML tags. */
const WHOLE = /(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)|!?\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]|(?<!!)\[([^[\]\n]+)\]\(([^()\n]+)\)|<\/?[a-z][^<>\n]*>/gi;

/** Emphasis as Obsidian reads it within a line; an underscore only between words, never inside one. */
const EMPHASIS: readonly { readonly pattern: RegExp; readonly marks: number; readonly style: Style }[] = [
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
    const span = masked.slice(from, to);
    // The earliest, and at one place the strongest.
    const [first] = EMPHASIS.flatMap(({ pattern, ...rule }) => {
      const found = pattern.exec(span);
      return found === null ? [] : [{ ...rule, at: from + found.index, end: from + found.index + found[0].length }];
    }).sort((a, b) => a.at - b.at);
    if (first === undefined) return plain(from, to, style);
    plain(from, first.at, style);
    read(first.at + first.marks, first.end - first.marks, { ...style, ...first.style });
    read(first.end, to, style);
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
 * links; everything else stays the text it is. A tag is left out. Plain data, never markup: a player's words do
 * nothing in the GM's vault.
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
