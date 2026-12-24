import { CommentPlaces } from './commentPlaces';
import type { Fences } from './fences';
import type { Findings } from './findings';
import type { NoteLine } from './noteLines';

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

/**
 * The comments of a note where each of its marks is one of a pair in a shape that is allowed by name; null otherwise.
 * 1. Both marks on one line of a paragraph or a list item, all of it plain words (`CommentPlaces`).
 * 2. A line at the left edge that begins with a mark, down to a line there that is the end mark and nothing else, or,
 *    for `<!--`, to the end of the line that holds `-->`.
 */
class CommentReader {
  private readonly comments: Comment[] = [];
  private next = 0;

  constructor(private readonly text: string, private readonly lines: readonly NoteLine[], private readonly marks: readonly Mark[], private readonly places: CommentPlaces) {}

  read(): readonly Comment[] | null {
    for (let index = 0; index < this.lines.length && this.next < this.marks.length; index += 1) {
      const line = this.lines[index];
      const place = this.places.read(index);
      if (line === undefined || !this.isMarked(line)) continue;
      const last = place.begins ? this.block(index, line) : null;
      if (last !== null) {
        index = last;
        this.places.endBlock();
      } else if (!place.within || !this.isLineRead(line)) return null;
    }
    return this.next < this.marks.length ? null : this.comments;
  }

  private isMarked(line: NoteLine): boolean {
    const mark = this.marks[this.next];
    return mark !== undefined && mark.at <= line.to;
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
    if (mark?.at !== line.from || close === null || close[0] <= line.to) return null;
    let last = index + 1;
    while ((this.lines[last]?.to ?? Infinity) < close[0]) last += 1;
    const end = this.lines[last];
    if (end === undefined || this.places.isFenced(last) || this.text.slice(close[1], end.to).trim() !== '' || (mark.opens === '%%' && close[0] !== end.from)) return null;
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
  const places = new CommentPlaces(text, lines, fences);
  const isOpen = fences.torn < last.end || lines.some((line, index) => line.from < last.at && !places.isFenced(index) && GOES_ON.test(text.slice(line.from, line.to)));
  const comments = isOpen ? null : new CommentReader(text, lines, marks, places).read();
  if (comments === null) return findings.inDoubt(first.at, 'a comment mark (%% or <!--)');
  for (const [from, to] of comments) findings.hideComment(from, to);
}
