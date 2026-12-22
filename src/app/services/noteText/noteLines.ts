/** A line of a note with what it stands in: a quote, a list item, an indent. */
export interface NoteLine {
  /** Where it begins and ends in the note, its line break left out. */
  readonly from: number;
  readonly to: number;
  /** Where its words begin: past quote marks, list marks and blanks. */
  readonly at: number;
  /** How many quotes it stands in. */
  readonly depth: number;
  /** How far its first mark or word stands in, inside its quotes. */
  readonly indent: number;
  /** How far its words stand in, inside its quotes. */
  readonly column: number;
  /** Whether it begins a list item. */
  readonly item: boolean;
  /** Whether it begins a quote within a list item, whose end is not told here. */
  readonly nested: boolean;
}

/** A block of code between fences: where its marks begin and end, and the language it names. */
export interface Fence {
  readonly from: number;
  readonly to: number;
  readonly language: string;
  /** Where the rest of its opening line begins, which no reader sees. */
  readonly info: number;
  /** Where its opening line ends. */
  readonly infoEnd: number;
}

const QUOTES = /(?:[ \t]*>)*/y;
const MARKS = /[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$))[ \t]*)*/ym;
const BLANKS = /[ \t]*/y;

const matchAt = (pattern: RegExp, text: string, at: number): string => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? '';
};

/** The line that begins at `from` and ends at `to`. */
function lineOf(text: string, from: number, to: number): NoteLine {
  const quotes = matchAt(QUOTES, text, from);
  const inside = from + quotes.length;
  const indent = matchAt(BLANKS, text, inside).length;
  const marks = matchAt(MARKS, text, inside);
  return { from, to, at: inside + marks.length, depth: (quotes + marks).replace(/[^>]/g, '').length, indent, column: marks.length, item: marks.length > indent, nested: marks.includes('>') };
}

/** The lines of a note, its line breaks in their normal form (`noteTextForPlayers`), from `start` on. */
export function noteLines(text: string, start = 0): NoteLine[] {
  const lines: NoteLine[] = [];
  for (let from = start; from <= text.length;) {
    const next = text.indexOf('\n', from);
    const to = next < 0 ? text.length : next;
    lines.push(lineOf(text, from, to));
    from = to + 1;
  }
  return lines;
}

/** What of a line stands from `at` on, as a line that stands in what the whole one stands in. */
export function restOfLine(text: string, line: NoteLine, at: number): NoteLine {
  const rest = lineOf(text, at, line.to);
  return { ...line, from: at, at: rest.at, depth: line.depth + rest.depth, item: line.item || rest.item, nested: line.nested || rest.nested || rest.depth > 0 };
}

/** A fence's opening line: backticks whose info holds no backtick, or tildes. */
const OPENING = /^(`{3,}|~{3,})[ \t]*([^\s]*)([^\n]*)$/;
/** Lines that are a block alone: a heading, a rule, a table's row. */
const ALONE = /^(?:#{1,6}(?:\s|$)|(?:-{3,}|={3,}|\*{3,}|_{3,})\s*$|\|)/;
/** Tags that begin a block of HTML, and end the paragraph before it. */
const HTML = /^<\/?(?:address|article|aside|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|li|link|main|menu|nav|ol|optgroup|option|p|pre|script|section|style|summary|table|tbody|td|textarea|tfoot|th|thead|title|tr|ul)(?=[\s/>]|$)/i;
/** Any other tag begins one where it stands on a line alone. */
const TAG_ALONE = /^<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>\s*$/i;
/** A comment at the beginning of a line ends the paragraph before it. */
const COMMENT = /^(?:%%|<!--)/;

const isBlank = (line: NoteLine): boolean => line.at >= line.to && !line.item;
const openingOf = (text: string, line: NoteLine): RegExpExecArray | null => {
  const opening = OPENING.exec(text.slice(line.at, line.to));
  return opening?.[1]?.startsWith('`') === true && `${opening[2]}${opening[3]}`.includes('`') ? null : opening;
};

/** Whether a line begins a block of its own, whatever stands before it. */
export const beginsBlock = (text: string, line: NoteLine): boolean => {
  const words = text.slice(line.at, line.to);
  return line.item || ALONE.test(words) || COMMENT.test(words) || HTML.test(words) || openingOf(text, line) !== null;
};

/** The line after the block of HTML that begins on line `index`: the next blank one; null where none begins there. */
export function htmlEnd(text: string, lines: readonly NoteLine[], index: number): number | null {
  const own = lines[index];
  const words = own === undefined ? '' : text.slice(own.at, own.to);
  if (own === undefined || !(HTML.test(words) || TAG_ALONE.test(words))) return null;
  let next = index + 1;
  for (let line = lines[next]; line !== undefined && text.slice(line.from, line.to).trim() !== '' && line.depth >= own.depth; line = lines[next]) next += 1;
  return next;
}

/** The line after the paragraph, heading or item that begins on line `index`. */
export function blockEnd(text: string, lines: readonly NoteLine[], index: number): number {
  const own = lines[index];
  let next = index + 1;
  if (own === undefined || isBlank(own) || ALONE.test(text.slice(own.at, own.to))) return next;
  for (let line = lines[next]; line !== undefined && !isBlank(line) && line.depth <= own.depth && !beginsBlock(text, line); line = lines[next]) next += 1;
  return next;
}

/** Whether line `index` stands in a quote or a list item, whose end then ends what it began. */
function isContained(lines: readonly NoteLine[], index: number): boolean {
  const own = lines[index];
  if (own === undefined || own.nested) return false;
  if (own.item || own.depth > 0) return true;
  for (let before = index - 1; own.column > 0 && before >= 0; before -= 1) {
    const line = lines[before];
    if (line === undefined || isBlank(line)) continue;
    if (line.item && line.indent < own.column) return line.depth === 0 && line.column <= own.column;
    if (line.indent < own.column) return false;
  }
  return false;
}

/** The line after the quote or list item that line `index` stands in: the first that stands further out and does not merely carry its paragraph on. */
export function containerEnd(text: string, lines: readonly NoteLine[], index: number): number {
  const own = lines[index];
  if (own === undefined || (own.depth === 0 && own.column === 0)) return lines.length;
  for (let next = index + 1; next < lines.length; next += 1) {
    const line = lines[next];
    const before = lines[next - 1];
    if (line === undefined || before === undefined) continue;
    if (isBlank(line) && line.depth < own.depth) return next;
    if (isBlank(line)) continue;
    const further = line.depth < own.depth || (line.depth === own.depth && line.indent < own.column);
    if (further && (isBlank(before) || beginsBlock(text, line))) return next;
  }
  return lines.length;
}

/**
 * The fenced block that begins on line `index`, with the line after it; null where none does. One
 * without a closing fence goes on to the end of the quote or item it began with, else of the note.
 */
export function fenceAt(text: string, lines: readonly NoteLine[], index: number): { readonly fence: Fence; readonly next: number } | null {
  const own = lines[index];
  const opening = own === undefined ? null : openingOf(text, own);
  if (own === undefined || opening === null) return null;
  // Four blanks in, and in no list, are code of another kind; one that names a language is taken for a plugin's to be safe
  if (own.indent > 3 && opening[2] === '' && !isContained(lines, index)) return null;
  const mark = opening[1] ?? '';
  const last = isContained(lines, index) ? containerEnd(text, lines, index) : lines.length;
  let next = index + 1;
  for (; next < last; next += 1) {
    const line = lines[next];
    const closing = line === undefined || line.item || line.depth !== own.depth || line.indent > Math.max(3, own.column) ? '' : text.slice(line.at, line.to).trim();
    if (closing.startsWith(mark) && closing === (mark[0] ?? '').repeat(closing.length)) {
      next += 1;
      break;
    }
  }
  return { fence: { from: own.at, to: lines[next - 1]?.to ?? text.length, language: opening[2] ?? '', info: own.to - (opening[3]?.length ?? 0), infoEnd: own.to }, next };
}

/** The end of the code span whose backticks begin at `at`, before `end`; null where none closes it. */
export function codeSpanEnd(text: string, at: number, end: number): { readonly marks: number; readonly end: number | null } {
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
