import { containsPoint, rectCentre } from '../geometry/rect';
import { boxColumn, type TextRow } from '../textReader/teach/boxes/boxRows';
import { sentenceOn } from '../textReader/teach/boxes/boxEnd';
import { gapOver, mayName, PARAGRAPH, styleOf } from '../textReader/teach/boxes/boxStart';
import type { BoxBook, BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import { pageLines } from '../textReader/teach/boxes/pageLines';

/**
 * A frame that ends too soon: the next line of its column goes on with its last sentence or its table, or stands with it
 * in the box the page prints round the statblock. Pure.
 */

const holds = ({ parts }: BoxedStatblock, page: number, row: TextRow): boolean => parts.some((part) => part.page === page && row.lines.some((line) => containsPoint(part.rect, ...rectCentre(line.bbox))));

/** A line of a table has this many numbers. */
const NUMBERS = 3;
const isTableRow = (row: TextRow): boolean => (row.lines.map((line) => line.text).join(' ').match(/(?<![\p{L}\d])[+\u2212\u2013-]?\d+%?(?![\p{L}\d])/gu) ?? []).length >= NUMBERS;

export function isCutShort(book: BoxBook, frame: BoxedStatblock, others: readonly BoxedStatblock[]): boolean {
  const [first, last] = [frame.parts[0], frame.parts.at(-1)];
  const column = last && boxColumn(pageLines(book.lines, last.page), last);
  if (!first || !last || !column) return false;
  const { rows, to } = column;
  const [end, next] = [rows[to], rows[to + 1]];
  if (!end || !next || [frame, ...others].some((each) => holds(each, last.page, next))) return false;
  const [name, line] = [boxColumn(pageLines(book.lines, first.page), first), next.lines[0]];
  const title = name?.rows[name.from]?.lines[0];
  if (title && line && styleOf(title) === styleOf(line) && mayName(book, line)) return false;
  const box = end.lines[0]?.container ?? null;
  const inBox = box !== null && next.lines.some((each) => each.container === box);
  return inBox || sentenceOn(rows, to + 1) || (gapOver(rows, to + 1) <= PARAGRAPH && isTableRow(end) && isTableRow(next));
}
