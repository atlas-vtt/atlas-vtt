import { containsPoint, rectCentre, type Rect } from '../geometry/rect';
import type { BookLine } from '../detect/detectTypes';
import { normKey } from '../detect/textNorm';
import { NAME_MAX_CHARS } from '../rules/thresholds';
import { namingWords } from '../textReader/teach/boxes/alikeWords';
import { linesInside } from '../textReader/teach/boxes/boxedRecords';
import { gapOver, heads, labelsUnder, mayName, PARAGRAPH, SHARED, styleOf } from '../textReader/teach/boxes/boxStart';
import type { BoxBook, BoxedStatblock } from '../textReader/teach/boxes/boxTypes';

/**
 * A frame that holds the name line of a second statblock: a line set as its own name is, that heads text as that one does,
 * where the other statblocks of the Book hold one such line each. Pure.
 */

/** A line larger than the text under it by this much is a title, though its words read as no name (a picture letter opens it). */
const TITLE = 1.1;
/** A title the Book prints this many times names a part of its statblocks. */
const PRINTED_AGAIN = 3;

function isTitle(book: BoxBook, line: BookLine): boolean {
  if (mayName(book, line)) return true;
  const next = book.lines[line.index + 1];
  const said = normKey(line.text);
  return next !== undefined && line.size > TITLE * next.size && /\p{L}{3}/u.test(line.text) && line.text.length <= NAME_MAX_CHARS
    && book.lines.filter((other) => other.size === line.size && normKey(other.text) === said).length < PRINTED_AGAIN;
}

/** The lines in the frame set as names are, each a name of its own: a title that wraps is one. */
function nameLines(book: BoxBook, own: readonly BookLine[], style: string): BookLine[] {
  const set = own.filter((line) => styleOf(line) === style && isTitle(book, line));
  return set.filter((line, at) => {
    const above = set[at - 1];
    const wraps = above !== undefined && above.page === line.page && above.index === line.index - 1 && gapOver([{ lines: [above], box: above.bbox }, { lines: [line], box: line.bbox }], 1) <= PARAGRAPH;
    const next = book.lines[line.index + 1];
    return !wraps && next !== undefined && own.includes(next) && (heads(line, next) || styleOf(next) === style);
  });
}

/** `read`: where the reader found the name; without it the first line that reads as one. */
export function holdsTwoNames(book: BoxBook, frame: BoxedStatblock, others: readonly BoxedStatblock[], read?: Rect): boolean {
  const own = linesInside(book.lines, frame);
  const page = frame.parts[0]?.page;
  const name = own.find((line) => read !== undefined && line.page === page && containsPoint(line.bbox, ...rectCentre(read))) ?? own.find((line) => isTitle(book, line));
  if (!name) return false;
  const names = nameLines(book, own, styleOf(name));
  const more = names.filter((line) => normKey(line.text) !== normKey(name.text));
  if (more.length === 0) return false;
  const usual = others.map((other) => nameLines(book, linesInside(book.lines, other), styleOf(name)).length).filter((count) => count > 0);
  if (usual.length > 0) return usual.filter((count) => count > 1).length < usual.length / 2;
  // No sibling tells how names are set here: the second line heads the labels the first one does, or the same words before values.
  const starts = names.map((line) => own.indexOf(line));
  const under = (line: BookLine): Set<string> => {
    const from = own.indexOf(line);
    const text = own.slice(from + 1, starts.find((at) => at > from) ?? own.length);
    return new Set([...labelsUnder(book, line), ...text.flatMap((each) => [...namingWords(each, false)])]);
  };
  const mine = under(name);
  return mine.size > 0 && more.some((line) => [...under(line)].filter((word) => mine.has(word)).length >= Math.min(SHARED, mine.size));
}
