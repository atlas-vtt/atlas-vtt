import type { BookLine } from '../detect/detectTypes';
import { normKey } from '../detect/textNorm';
import { linesInside } from '../textReader/teach/boxes/boxedRecords';
import { gapOver, heads, labelsUnder, mayName, PARAGRAPH, SHARED, styleOf } from '../textReader/teach/boxes/boxStart';
import type { BoxBook, BoxedStatblock } from '../textReader/teach/boxes/boxTypes';

/**
 * A frame that holds the name line of a second statblock: a line set as its own name is, that heads text as that one does,
 * where the other statblocks of the Book hold one such line each. Pure.
 */

/** The lines in the frame set as names are, each a name of its own: a title that wraps is one. */
function nameLines(book: BoxBook, own: readonly BookLine[], style: string): BookLine[] {
  const set = own.filter((line) => styleOf(line) === style && mayName(book, line));
  return set.filter((line, at) => {
    const above = set[at - 1];
    const wraps = above !== undefined && above.page === line.page && above.index === line.index - 1 && gapOver([{ lines: [above], box: above.bbox }, { lines: [line], box: line.bbox }], 1) <= PARAGRAPH;
    const next = book.lines[line.index + 1];
    return !wraps && next !== undefined && own.includes(next) && (heads(line, next) || styleOf(next) === style);
  });
}

export function holdsTwoNames(book: BoxBook, frame: BoxedStatblock, others: readonly BoxedStatblock[]): boolean {
  const own = linesInside(book.lines, frame);
  const name = own.find((line) => mayName(book, line));
  if (!name) return false;
  const names = nameLines(book, own, styleOf(name));
  const more = names.filter((line) => normKey(line.text) !== normKey(name.text));
  if (more.length === 0) return false;
  const usual = others.map((other) => nameLines(book, linesInside(book.lines, other), styleOf(name)).length).filter((count) => count > 0);
  if (usual.length >= 2) return usual.filter((count) => count > 1).length < usual.length / 2;
  // No sibling tells how names are set here: the second line heads the labels the first one does.
  const mine = labelsUnder(book, name);
  return mine.size > 0 && more.some((line) => [...labelsUnder(book, line)].filter((label) => mine.has(label)).length >= Math.min(SHARED, mine.size));
}
