import { BULLET_START, joinSpans } from '../../detect/bookPages';
import type { BookLine, LineSpan } from '../../detect/detectTypes';
import { spanText } from '../../detect/textNorm';
import { unionRect, type Rect } from '../../geometry/rect';

/** Lines of a book as one text, each stretch of which says where on which page it stands and whether it is set bold. Pure. */

interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly page: number;
  /** The line it stands in, by its index in the Book. */
  readonly line: number;
  readonly rect: Rect;
  readonly bold: boolean;
}

export interface PlacedText {
  readonly text: string;
  readonly stretches: readonly Stretch[];
}

export const NO_TEXT: PlacedText = { text: '', stretches: [] };

const visible = (span: LineSpan): boolean => !span.symbol && span.text.trim() !== '';

/** A text built up span by span. */
class Writer {
  private text = '';
  private readonly stretches: Stretch[] = [];

  /** One space, but at the start and after another. */
  space(): void {
    if (this.text !== '' && !/\s$/.test(this.text)) this.text += ' ';
  }

  /** What follows starts a line of its own. */
  breakLine(open: string): void {
    this.text = `${this.text.trimEnd()}\n${open}`;
  }

  /** The hyphen the last line ends in goes, as the next line goes on with its word. */
  dropHyphen(): void {
    this.text = this.text.replace(/[-\u2010]$/, '');
  }

  write(span: LineSpan, { page, index }: BookLine): void {
    const text = spanText(span.text);
    if (/^\s/.test(text)) this.space();
    const from = this.text.length;
    this.text += text.trim();
    this.stretches.push({ from, to: this.text.length, page, line: index, rect: span.bbox, bold: span.bold });
    if (/\s$/.test(text)) this.space();
  }

  get done(): PlacedText {
    return { text: this.text.trimEnd(), stretches: this.stretches };
  }
}

/** The line's words. Where it starts anew the break says what its printed bullet did. */
function wordsOf({ spans }: BookLine, anew: boolean): LineSpan[] {
  const [first, ...rest] = spans.filter(visible);
  if (!first) return [];
  return [anew ? { ...first, text: first.text.replace(BULLET_START, '') } : first, ...rest].filter(visible);
}

/** `lines` as one text; `breaks`: how a line starts anew ("- "), `null` where it goes on with the one before. */
export function placedText(lines: readonly BookLine[], breaks: (line: BookLine) => string | null = () => null): PlacedText {
  const writer = new Writer();
  lines.forEach((line, at) => {
    const before = lines[at - 1];
    const open = before ? breaks(line) : null;
    if (open !== null) writer.breakLine(open);
    else if (before?.endHyphen === 'join') writer.dropHyphen();
    else if (before && before.endHyphen === null) writer.space();
    let last: LineSpan | null = null;
    for (const span of wordsOf(line, open !== null)) {
      if (last && joinSpans([last, span]).length > last.text.trim().length + span.text.trim().length) writer.space();
      writer.write(span, line);
      last = span;
    }
  });
  return writer.done;
}

/** The part of `placed` from `from` to `to`, without the spaces around it. */
export function cut({ text, stretches }: PlacedText, from: number, to = text.length): PlacedText {
  const whole = text.slice(from, to);
  const start = from + (whole.length - whole.trimStart().length);
  const own = whole.trim();
  const end = start + own.length;
  return {
    text: own,
    stretches: stretches.flatMap((each): Stretch[] => {
      const [a, b] = [Math.max(each.from, start), Math.min(each.to, end)];
      if (a >= b) return [];
      const [x0, y0, x1, y1] = each.rect;
      const wide = (x1 - x0) / Math.max(1, each.to - each.from);
      return [{ ...each, from: a - start, to: b - start, rect: [x0 + (a - each.from) * wide, y0, x0 + (b - each.from) * wide, y1] }];
    }),
  };
}

/** Where the text stands: on each page one rectangle a line. */
export function placesOf({ stretches }: PlacedText): ReadonlyMap<number, readonly Rect[]> {
  const pages = new Map<number, Map<number, Rect>>();
  for (const { page, line, rect } of stretches) {
    const lines = pages.get(page) ?? new Map<number, Rect>();
    const known = lines.get(line);
    lines.set(line, known ? unionRect(known, rect) : rect);
    pages.set(page, lines);
  }
  return new Map([...pages].map(([page, lines]) => [page, [...lines.values()]]));
}

/** The words set bold, as they follow each other: neighbours are one. */
export function boldRuns({ text, stretches }: PlacedText): readonly { readonly from: number; readonly to: number; readonly text: string }[] {
  const runs: { from: number; to: number }[] = [];
  for (const { from, to, bold } of stretches) {
    if (!bold) continue;
    const last = runs[runs.length - 1];
    if (last && text.slice(last.to, from).trim() === '') last.to = to;
    else runs.push({ from, to });
  }
  return runs.map((run) => ({ ...run, text: text.slice(run.from, run.to) }));
}
