import type { BookLine } from '../../../detect/detectTypes';
import { norm } from '../../../detect/textNorm';
import type { Rect } from '../../../geometry/rect';
import { decideHyphen, lineEndBreak } from '../../../normalise/hyphenRule';
import type { SpanId } from '../../../pipeline/analysisTypes';
import type { DraggedWord, FixBook } from './fixTypes';
import { lineChars, type Letter } from './lineLetters';

/**
 * The words a drag took, as the value they set and as a place in the book's lines. The value is the words' own text,
 * as the screen established and showed them. To learn where the book prints it, the learner finds the letters of its
 * own lines that stand where the words do: both know where every letter of the page stands, the screen from the
 * page's text layer and the book from the glyphs it read, and the text only confirms what the letters found. Where
 * they do not spell the words, or the reader cannot say them, the words have no place and teach nothing. Pure.
 */

/** Words taken as a value: without a separator they were taken with ("Darkvision 60 ft.;", "−2 |"). */
export function takenText(text: string): string {
  return text.trim().replace(/\s*[;,|]+$/, '');
}

/**
 * What the words set as a value, and what the screen shows of them: their texts in order, without a separator after
 * the last. A word broken at the end of its line runs into the next line's first word as the reader joins a break the
 * book has not decided: the hyphen stays, a soft one goes. The screen holds no count of the book's words to decide more.
 */
export function draggedText(words: readonly DraggedWord[]): string {
  let out = '';
  words.forEach((word, at) => {
    const before = words[at - 1];
    const broken = before && (before.page !== word.page || before.line !== word.line) ? lineEndBreak(out, word.text) : null;
    if (broken) out = (decideHyphen(broken, new Map()) === 'join' ? out.replace(/\u00ad\s*$/u, '') : out.trimEnd()) + word.text;
    else out += out === '' ? word.text : ` ${word.text}`;
  });
  return takenText(out);
}

export interface Selection {
  /** The words' texts, as they were taken. */
  readonly text: string;
  readonly spans: readonly SpanId[];
  /** The whole text of the line it starts on, and where in it it starts. */
  readonly head: { readonly text: string; readonly offset: number };
  /** The words on each line, and the lead-in the line opens with: a first span set bold or italic where the rest of the line is not. */
  readonly rows: readonly { readonly text: string; readonly lead: string | null }[];
}

function leadIn(line: BookLine, from: number): string | null {
  const spans = line.spans.filter((span) => !span.symbol && span.text.trim() !== '');
  const [first, ...rest] = spans;
  const styled = (span: (typeof spans)[number]): boolean => span.bold || span.italic;
  return from === 0 && first && rest.length > 0 && styled(first) && !rest.every(styled) ? first.text.trim() : null;
}

/** A letter's middle lies inside a word's box give or take this many points: the two readings round a glyph's box otherwise. */
const ROUNDING = 0.3;

/** Why dragged words have no place in the book's lines. */
export type NoPlace =
  /** A word holds no letter of the book's lines, or the letters of one word lie on two lines. */
  | 'unplaced'
  /** The words' lines do not follow one another as the words do. */
  | 'out-of-order'
  /** A letter between the words' letters on a line stands outside them. */
  | 'broken'
  /** The words hold a letter the reader leaves out of its line: a symbol font's glyph. */
  | 'unsaid'
  /** The letters standing where the words do do not spell them. */
  | 'spelling';

const squeezed = (text: string): string => norm(text).replace(/\s+/g, '').toLowerCase();

const meets = (a: Rect, b: Rect): boolean => a[0] <= b[2] + ROUNDING && b[0] <= a[2] + ROUNDING && a[1] <= b[3] + ROUNDING && b[1] <= a[3] + ROUNDING;

/**
 * Whether a letter of the book stands in a word's box: its middle lies inside the box, and the box's middle lies at the
 * letter's height. A word of glyphs set large (a run of tall bullets) reaches over the line above, whose letters' middles
 * then lie inside it too.
 */
function holds(word: Rect, letter: Rect): boolean {
  const [x, y, middle] = [(letter[0] + letter[2]) / 2, (letter[1] + letter[3]) / 2, (word[1] + word[3]) / 2];
  return x >= word[0] - ROUNDING && x <= word[2] + ROUNDING && y >= word[1] - ROUNDING && y <= word[3] + ROUNDING && middle >= letter[1] - ROUNDING && middle <= letter[3] + ROUNDING;
}

/** A book line that holds letters standing where dragged words do: its letters, and the words (by index) each of those letters stands in. */
interface Held {
  readonly line: BookLine;
  readonly letters: readonly Letter[];
  readonly words: ReadonlyMap<number, number>;
}

/** The book lines of the words' pages whose spans meet the words' boxes, each with its letters that stand in a word. */
function heldLines(book: Pick<FixBook, 'lines' | 'letters'>, words: readonly DraggedWord[]): Held[] {
  const held: Held[] = [];
  for (const page of new Set(words.map((word) => word.page))) {
    const own = words.flatMap((word, at) => (word.page === page ? [{ rect: word.rect, at }] : []));
    for (const line of book.lines) {
      if (line.page !== page || !line.spans.some((span) => own.some((word) => meets(span.bbox, word.rect)))) continue;
      const letters = book.letters(line);
      const inWords = new Map<number, number>();
      letters.forEach((letter, at) => {
        const box = letter.text.trim() === '' ? null : letter.box;
        const word = box ? own.find((each) => holds(each.rect, box)) : undefined;
        if (word) inWords.set(at, word.at);
      });
      if (inWords.size > 0) held.push({ line, letters, words: inWords });
    }
  }
  return held;
}

/** The run of `held`'s letters that stand in its words, as places in `lineChars`: whole, unbroken, said by the reader, spelling them. */
function runOf(held: Held, words: readonly DraggedWord[]): { readonly from: number; readonly to: number } | NoPlace {
  const at = [...held.words.keys()];
  const [first, last] = [Math.min(...at), Math.max(...at)];
  const run = held.letters.slice(first, last + 1).flatMap((letter, offset) => (letter.text.trim() === '' ? [] : [{ letter, held: held.words.has(first + offset) }]));
  if (run.some((each) => !each.held)) return 'broken';
  const [from, to] = [held.letters[first]?.kept, held.letters[last]?.kept];
  if (run.some((each) => each.letter.kept === null) || from === undefined || to === undefined || from === null || to === null) return 'unsaid';
  return squeezed(run.map((each) => each.letter.text).join('')) === squeezed(words.map((word) => word.text).join('')) ? { from, to } : 'spelling';
}

/**
 * Where the words a drag took stand in the book's lines, line after line, or why they have no place there: on each
 * line, the letters standing in the words must be one unbroken run that spells them, each word holding some of them;
 * the lines follow one another as the words do. No other place is looked for.
 */
export function placeWords(book: Pick<FixBook, 'lines' | 'letters'>, words: readonly DraggedWord[]): Selection | NoPlace {
  const held = heldLines(book, words);
  const lineOf = new Map<number, Held>();
  for (const each of held) {
    for (const word of each.words.values()) {
      if (lineOf.has(word) && lineOf.get(word) !== each) return 'unplaced';
      lineOf.set(word, each);
    }
  }
  if (words.length === 0 || words.some((_word, at) => !lineOf.has(at))) return 'unplaced';
  const rows = held.map((each) => ({ held: each, at: words.flatMap((_word, at) => (lineOf.get(at) === each ? [at] : [])) })).sort((a, b) => (a.at[0] ?? 0) - (b.at[0] ?? 0));
  if (rows.some((row) => row.at.length !== (row.at.at(-1) ?? 0) - (row.at[0] ?? 0) + 1)) return 'out-of-order';
  const spans = new Set<SpanId>();
  const lines: Selection['rows'][number][] = [];
  let head: Selection['head'] | null = null;
  for (const row of rows) {
    const own = row.at.flatMap((at) => words[at] ?? []);
    const run = runOf(row.held, own);
    if (typeof run === 'string') return run;
    const chars = lineChars(row.held.line);
    // `lineChars` holds a character a place; the head's offset counts UTF-16 units, as its text is searched.
    head ??= { text: chars.map((char) => char.text).join(''), offset: chars.slice(0, run.from).map((char) => char.text).join('').length };
    lines.push({ text: own.map((word) => word.text).join(' '), lead: leadIn(row.held.line, chars.slice(0, run.from).every((char) => char.text.trim() === '') ? 0 : run.from) });
    for (const char of chars.slice(run.from, run.to + 1)) if (char.span) spans.add(char.span);
  }
  return head ? { text: words.map((word) => word.text).join(' '), spans: [...spans], head, rows: lines } : 'unplaced';
}

/** Where the words a drag took stand in the book's lines (`placeWords`); `null` where they have no place there. */
export function wordsPlace(book: Pick<FixBook, 'lines' | 'letters'>, words: readonly DraggedWord[]): Selection | null {
  const place = placeWords(book, words);
  return typeof place === 'string' ? null : place;
}
