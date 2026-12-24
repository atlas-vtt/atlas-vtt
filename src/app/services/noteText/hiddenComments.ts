import type { Fences } from './fences';
import type { Findings } from './findings';
import type { NoteLine } from './noteLines';
import { isEmptyLine, isFenced, isPlainRun } from './plainRun';

/** A mark that begins a comment, or ends one (`%%`). */
interface Mark {
  readonly at: number;
  readonly end: number;
  readonly opens: '%%' | '<!--';
}

type Comment = readonly [from: number, to: number];

const MARK = /%{2,}|<!--/g;
/** What goes on past blank lines without a fence: formulas, and HTML that ends with a tag or a mark of its own. */
const GOES_ON = /\$\$|<(?:pre|script|style|textarea)\b|<\?|<!(?!--)/i;
const LETTER = /^[\p{L}\p{N}]/u;
const DIGIT = /\d$/;

const marksOf = (text: string, start: number): Mark[] => [...text.slice(start).matchAll(MARK)].map(({ 0: mark, index }) => ({ at: start + index, end: start + index + mark.length, opens: mark === '<!--' ? mark : '%%' }));

/** How far a fence may stand in and be one wherever it stands: further in, it is code or words to some readers. */
const MOST_BLANKS = 3;

/**
 * The comments of a note where each of its marks is one of a pair in a shape that is allowed by name; null otherwise.
 * 1. Both marks on one line.
 * 2. A line at the left edge that begins with a mark, down to a line there that is the end mark and nothing else, or,
 *    for `<!--`, to the end of the line that holds `-->`; right above it no list, quote or line that stands in.
 *
 * Either counts only where nothing in the whole run of lines around it, from one empty line to the next, can change
 * what a mark means (`isPlainRun`). Which line begins a paragraph, a list or a heading is never asked: readers differ in
 * that, and nothing within a line goes on past an empty one.
 */
class CommentReader {
  private readonly comments: Comment[] = [];
  private next = 0;

  constructor(private readonly text: string, private readonly lines: readonly NoteLine[], private readonly marks: readonly Mark[], private readonly fences: Fences) {}

  read(): readonly Comment[] | null {
    // The part of a run under way: from its first line or the one after a comment over lines
    let first = 0;
    let isMarked = false;
    // No list, quote or line that stands in so far
    let isAtEdge = true;
    for (let index = 0; index < this.lines.length; index += 1) {
      const line = this.lines[index];
      if (line === undefined || isEmptyLine(this.text, line)) {
        if (isMarked && !this.isPlain(first, index)) return null;
        if (this.next >= this.marks.length) return this.comments;
        [first, isMarked, isAtEdge] = [index + 1, false, true];
        continue;
      }
      const mark = this.marks[this.next];
      const last = isAtEdge && mark?.at === line.from ? this.block(index, line) : null;
      isMarked ||= mark !== undefined && mark.at <= line.to;
      if (last === null) {
        isAtEdge &&= line.at === line.from;
        if (mark !== undefined && mark.at <= line.to && !this.isLineRead(line)) return null;
        continue;
      }
      if (!this.isPlain(first, index)) return null;
      index = last;
      first = last + 1;
    }
    return this.next < this.marks.length || (isMarked && !this.isPlain(first, this.lines.length)) ? null : this.comments;
  }

  private isPlain(first: number, end: number): boolean {
    return isPlainRun(this.text, this.lines, this.fences, first, end);
  }

  /** Where the mark at `next` is closed: the next mark, for a comment of HTML the first `-->` before any other. */
  private closeOf(mark: Mark): Comment | null {
    const next = this.marks[this.next + 1];
    if (mark.opens === '%%') return mark.end - mark.at === 2 && next?.opens === '%%' && next.end - next.at === 2 ? [next.at, next.end] : null;
    const at = this.text.indexOf('-->', mark.end);
    // A browser takes `<!-->` for a whole comment
    return at < 0 || /^-?>/.test(this.text.slice(mark.end, mark.end + 2)) || (next !== undefined && next.at < at) ? null : [at, at + 3];
  }

  private take(mark: Mark, end: number): void {
    this.comments.push([mark.at, end]);
    this.next += mark.opens === '%%' ? 2 : 1;
  }

  /** Reads the comment that begins the line `index` and ends lines after it; its last line, or null for none. */
  private block(index: number, line: NoteLine): number | null {
    const mark = this.marks[this.next];
    const close = mark === undefined ? null : this.closeOf(mark);
    if (mark?.at !== line.from || close === null || close[0] <= line.to || isFenced(this.fences, index, index + 1)) return null;
    let last = index + 1;
    while ((this.lines[last]?.to ?? Infinity) < close[0]) last += 1;
    const end = this.lines[last];
    if (end === undefined || isFenced(this.fences, last, last + 1) || this.text.slice(close[1], end.to).trim() !== '' || (mark.opens === '%%' && close[0] !== end.from)) return null;
    this.take(mark, close[1]);
    return last;
  }

  /** Reads the comments of a line, each whole within it; false where one is not. */
  private isLineRead(line: NoteLine): boolean {
    for (let mark = this.marks[this.next]; mark !== undefined && mark.at <= line.to; mark = this.marks[this.next]) {
      const close = this.closeOf(mark);
      if (close === null || close[1] > line.to || !this.isMeant(mark, close)) return false;
      this.take(mark, close[1]);
    }
    return true;
  }

  /** Whether two marks look like the two of one comment: `50%%` is a number with a mark too many, `%%this` begins a comment and ends none, and nobody writes an empty one. */
  private isMeant(mark: Mark, [from, to]: Comment): boolean {
    const { text } = this;
    if (mark.opens === '<!--') return true;
    return !DIGIT.test(text.slice(Math.max(0, mark.at - 1), mark.at)) && !LETTER.test(text.slice(to, to + 2)) && text.slice(mark.end, from).trim() !== '';
  }
}

/** Hides the comments the GM wrote for themselves (`%% %%`, `<!-- -->`). Where one mark is in no shape that counts, the note is in doubt from its first. */
export function hideComments(text: string, start: number, lines: readonly NoteLine[], fences: Fences, findings: Findings): void {
  const marks = marksOf(text, start);
  const [first, last] = [marks[0], marks.at(-1)];
  if (first === undefined || last === undefined) return;
  const isOpen = fences.torn < last.end || GOES_ON.test(text.slice(start, last.at)) || fences.all.some((fence) => fence.from < last.at && (lines[fence.first]?.column ?? 0) > MOST_BLANKS);
  const comments = isOpen ? null : new CommentReader(text, lines, marks, fences).read();
  if (comments === null) return findings.inDoubt(first.at, 'a comment mark (%% or <!--)');
  for (const [from, to] of comments) findings.hideComment(from, to);
}
