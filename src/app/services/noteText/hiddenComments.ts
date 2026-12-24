import type { Findings } from './findings';
import { columnWithin, isBlank, type NoteLine } from './noteLines';

/** A mark that begins a comment, or ends one (`%%`). */
interface Mark {
  readonly at: number;
  readonly end: number;
  readonly opens: '%%' | '<!--';
  /** The index of its line. */
  readonly line: number;
}

const MARK = /%{2,}|<!--/g;
/** What begins a block of its own, before which a paragraph ends. */
const BEGINS_BLOCK = /^(?:#{1,6}(?:\s|$)|(?:-{3,}|={3,}|\*{3,}|_{3,})\s*$|\||%%|<|\[\^|`{3}|~{3})/;
const TAGS = /<(\/?)(?!(?:br|hr|img|input|https?|mailto)\b)[a-z]/gi;
/** Whether some words end an element that does not begin in them. */
function endsElement(words: string): boolean {
  let open = 0;
  return [...words.matchAll(TAGS)].some(([, end]) => (open += end === '/' ? -1 : 1) < 0);
}
/** An address of the web that goes on to where the text ends: it takes in every mark up to the next blank. */
const IN_ADDRESS = /(?:https?:\/\/|www\.)[^ \t\n]*$/i;
const FOOTNOTE = /^\[\^[^\]\s]+\]:/;
const LETTER = /^[\p{L}\p{N}]/u;
const DIGIT = /\d/;

function marksOf(text: string, start: number, lines: readonly NoteLine[]): Mark[] {
  let line = 0;
  return [...text.slice(start).matchAll(MARK)].map(({ 0: mark, index }) => {
    const at = start + index;
    while ((lines[line]?.to ?? Infinity) < at) line += 1;
    return { at, end: at + mark.length, opens: mark === '<!--' ? mark : '%%', line };
  });
}

/** The comments of a note, read one after the other. */
class CommentReader {
  constructor(private readonly text: string, private readonly lines: readonly NoteLine[], private readonly notInWords: Uint8Array) {}

  /** Where the comment `mark` begins ends; null where that is in doubt. `next`: the mark after it. */
  endOf(mark: Mark, next: Mark | undefined): number | null {
    // Within a comment an address is none, so only the mark that begins one can be part of it
    if (!this.isPlain(mark.at, mark.end) || IN_ADDRESS.test(this.text.slice(this.lines[mark.line]?.from ?? 0, mark.at))) return null;
    if (mark.opens === '%%') return next?.opens === '%%' && this.isPlain(next.at, next.end) && this.isMeant(mark, next) && this.isPair(mark, next.at, next.line) ? next.end : null;
    const close = this.text.indexOf('-->', mark.end);
    // A browser takes `<!-->` for a whole comment
    if (close < 0 || /^-?>/.test(this.text.slice(mark.end, mark.end + 2)) || (next !== undefined && next.at < close) || !this.isPlain(close, close + 3)) return null;
    let line = mark.line;
    while ((this.lines[line]?.to ?? Infinity) < close) line += 1;
    // What follows the comment on its last line may be HTML still
    if (next !== undefined && next.line === line) return null;
    return this.isPair(mark, close, line) ? close + 3 : null;
  }

  /** Whether two marks look like the two of one comment: `50%%` is a number with a mark too many, `%%this` begins a comment and ends none, and nobody writes an empty one, or one that ends an element it does not begin. */
  private isMeant(mark: Mark, next: Mark): boolean {
    const { text } = this;
    const words = text.slice(mark.end, next.at);
    return !DIGIT.test(text.charAt(mark.at - 1)) && !LETTER.test(text.slice(next.end, next.end + 2)) && words.trim() !== '' && !endsElement(words);
  }

  /** Whether every reader takes the mark from `at` to `end` for one: it stands in plain words, whole and not escaped. */
  isPlain(at: number, end: number): boolean {
    return this.notInWords[at] === 0 && this.notInWords[end - 1] === 0 && this.text[at - 1] !== '\\' && (this.text[at] !== '%' || end - at === 2);
  }

  /** Whether a line belongs to a footnote (`[^1]: …`), where a block of code or a blank line in a comment ends the comment. */
  private isInFootnote(at: number): boolean {
    const begins = this.lines.slice(0, at + 1).findLastIndex(isBlank) + 1;
    return this.lines.slice(begins, at + 1).some((line) => FOOTNOTE.test(this.text.slice(line.at, line.to)));
  }

  /** Whether every reader takes the marks at `mark` and at `close`, on line `last`, for one comment's. */
  private isPair(mark: Mark, close: number, last: number): boolean {
    const { text, lines } = this;
    const [open, end] = [lines[mark.line], lines[last]];
    if (open === undefined || end === undefined || (open.nested && open !== end)) return false;
    if (open === end) return true;
    if (this.isInFootnote(mark.line)) return false;
    const between = lines.slice(mark.line + 1, last + 1);
    const alone = close === end.at;
    const endsLine = text.slice(close + (mark.opens === '%%' ? 2 : 3), end.to).trim() === '';
    if (mark.at !== open.at) return !between.some((line) => isBlank(line) || line.item || line.nested || line.quotes !== open.quotes || BEGINS_BLOCK.test(text.slice(line.at, line.to)));
    // A comment that begins a line goes on to its end mark, past blank lines, as long as its quote or list item does
    if (between.some((line) => columnWithin(text, open, line) === null) || (alone && (columnWithin(text, open, end) ?? 0) > open.column + 3)) return false;
    return endsLine || (!alone && !between.some(isBlank));
  }
}

/** Hides the comments the GM wrote for themselves (`%% %%`, `<!-- -->`), up to the first whose beginning or end is in doubt. */
export function hideComments(text: string, start: number, lines: readonly NoteLine[], notInWords: () => Uint8Array, findings: Findings): void {
  const marks = marksOf(text, start, lines);
  if (marks.length === 0) return;
  const reader = new CommentReader(text, lines, notInWords());
  const percents = marks.filter(({ opens }) => opens === '%%');
  // One mark too many, or one that may be none, and nobody tells which two belong together
  if (percents.length % 2 === 1 || !percents.every(({ at, end }) => reader.isPlain(at, end))) findings.inDoubt(percents[0]?.at ?? start, 'a comment mark (%% or <!--)');
  for (let index = 0; index < marks.length; index += 1) {
    const mark = marks[index];
    if (mark === undefined || mark.at >= findings.doubtFrom) return;
    const end = reader.endOf(mark, marks[index + 1]);
    if (end === null) return findings.inDoubt(mark.at, 'a comment mark (%% or <!--)');
    findings.hideComment(mark.at, end);
    if (mark.opens === '%%') index += 1;
  }
}
