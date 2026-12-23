import { columnWithin, isBlank, type NoteLine } from './noteLines';

/** A block of code between fences: the lines it goes from and to, where it stands, and the language it names. */
export interface Fence {
  readonly first: number;
  readonly last: number;
  readonly from: number;
  readonly to: number;
  readonly language: string;
  /** Where the rest of its opening line begins and ends, which no reader sees. */
  readonly info: number;
  readonly infoEnd: number;
}

export interface Fences {
  /** The fences whose beginning and end nobody reads otherwise, in order. */
  readonly all: readonly Fence[];
  /** Where the first other one begins: from there on nobody tells for sure what is code. Infinity where every fence is plain. */
  readonly torn: number;
}

/** Fences whose words are a text to read, whatever they name: admonitions and plain text. */
const READABLE = /^(?:ad-.*|text|txt|md|markdown)$/i;
/** Whether a fenced block is one a plugin reads (a statblock, a query): Obsidian shows what the plugin makes of it, never its words. */
export const isPluginBlock = (language: string): boolean => language !== '' && !READABLE.test(language);

const OPENING = /^(`{3,}|~{3,})[ \t]*([^\s]*)([^\n]*)$/;

const FENCE = /^(?:`{3}|~{3})/;
/** What a fence may name as its language; other marks there are words gone astray. */
const LANGUAGE = /^[\w{}+#.:=-]*$/;
/** Backticks with others behind them, which are code within a line. */
const IN_LINE = /^(`+)[^`]+\1(?!`)/;

/**
 * How far what the fence on line `first` stands in goes in: a list item's words, else nothing. Null
 * where a list before it may hold it, since only its own item tells how far that goes in.
 */
function columnAround(lines: readonly NoteLine[], first: number): number | null {
  const own = lines[first];
  if (own === undefined || own.item || own.column === 0) return own?.column ?? null;
  for (let index = first - 1; index >= 0; index -= 1) {
    const [line, before] = [lines[index], lines[index - 1]];
    if (line === undefined) return null;
    if (isBlank(line)) {
      if (line.quotes < own.quotes) return 0;
    } else if (line.item || line.nested || line.quotes !== own.quotes) return null;
    // Words at the margin after a blank line end every list
    else if (line.column === 0 && (before === undefined || isBlank(before))) return 0;
  }
  return 0;
}

/**
 * The line that ends the fence opened by `marks` on line `first`, or null where that is not plain:
 * the next line that begins with marks of a fence must hold nothing but as many of its own, up to
 * three blanks further in than what the fence stands in, and every line before it must stand in that
 * as well. Where a list may hold the fence, both go by the fence itself. A fence without a language
 * around nothing is more likely the end of one and the beginning of the next.
 */
function lastLine(text: string, lines: readonly NoteLine[], first: number, marks: string): number | null {
  const own = lines[first];
  if (own === undefined || own.nested) return null;
  const around = columnAround(lines, first);
  const [least, most] = around === null || own.column > around + 3 ? [own.column, own.column] : [around, around + 3];
  for (let next = first + 1; next < lines.length; next += 1) {
    const line = lines[next];
    const column = line === undefined ? null : columnWithin(text, { ...own, column: least }, line);
    if (line === undefined || column === null) return null;
    const words = text.slice(line.at, line.to).trimEnd();
    if (!FENCE.test(words)) continue;
    const isEmpty = text.slice(own.at + marks.length, line.from).trim() === '';
    return !isEmpty && words.length >= marks.length && column <= most && line.quotes === own.quotes && !line.item && !line.nested && words === marks.charAt(0).repeat(words.length) ? next : null;
  }
  return null;
}

/** The fenced blocks among the lines of a note. */
export function fencesOf(text: string, lines: readonly NoteLine[]): Fences {
  const all: Fence[] = [];
  for (let first = 0; first < lines.length; first += 1) {
    const own = lines[first];
    const words = own === undefined ? '' : text.slice(own.at, own.to);
    const opening = OPENING.exec(words);
    if (own === undefined || opening === null || IN_LINE.test(words)) continue;
    const isTorn = !LANGUAGE.test(opening[2] ?? '') || (words.startsWith('`') && words.slice(opening[1]?.length).includes('`'));
    const last = isTorn ? null : lastLine(text, lines, first, opening[1] ?? '');
    if (last === null) return { all, torn: own.at };
    all.push({ first, last, from: own.at, to: lines[last]?.to ?? text.length, language: opening[2] ?? '', info: own.to - (opening[3]?.length ?? 0), infoEnd: own.to });
    first = last;
  }
  return { all, torn: Infinity };
}
