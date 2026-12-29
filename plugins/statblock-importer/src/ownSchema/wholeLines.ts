import { normKey } from '../detect/textNorm';
import { containsPoint, containsRect, rectCentre, unionRect } from '../geometry/rect';
import { sentenceOn } from '../textReader/teach/boxes/boxEnd';
import { boxColumn, type TextRow } from '../textReader/teach/boxes/boxRows';
import { mayName, sameParagraph, styleOf } from '../textReader/teach/boxes/boxStart';
import type { BoxBook, BoxedStatblock, BoxPart } from '../textReader/teach/boxes/boxTypes';
import { pageLines } from '../textReader/teach/boxes/pageLines';

/**
 * A box drawn by hand means the statblock under it, and its frame is moved to where that one starts and ends. No line that
 * stood whole in the box is lost by that: the frame takes back what is no other statblock's, which is a line in another's
 * frame, one set as a name is and all under it, and text that only runs on into the box. Pure.
 */

/** Points the ink of a line may stand out of the box it is whole in. */
const INK = 1;
/** Points of room around the lines, as every frame has. */
const ROOM = 2;

const holds = ({ parts }: BoxedStatblock, page: number, row: TextRow): boolean => parts.some((part) => part.page === page && row.lines.some((line) => containsPoint(part.rect, ...rectCentre(line.bbox))));

/** The rows of a drawn part that go to its statblock besides those `part` of its frame holds, over and under them. */
function rowsBeside(book: BoxBook, drawn: BoxPart, part: BoxPart, others: readonly BoxedStatblock[]): readonly TextRow[] {
  const column = drawn.page === part.page ? boxColumn(pageLines(book.lines, drawn.page), drawn) : null;
  if (!column) return [];
  const { rows } = column;
  const isOwn = (row: TextRow, at: number): boolean => at >= column.from && at <= column.to && holds({ parts: [part] }, part.page, row);
  const isWhole = ({ lines }: TextRow): boolean => lines.some((line) => containsRect(drawn.rect, line.bbox, INK));
  const own = [rows.findIndex(isOwn), rows.findLastIndex(isOwn)] as const;
  let [from, to] = [rows.findIndex(isWhole), rows.findLastIndex(isWhole)];
  if (own[0] < 0 || from < 0) return [];
  const runsOn = (at: number): boolean => sameParagraph(rows, at) || sentenceOn(rows, at);
  while (from < own[0] && runsOn(from)) from++;
  while (to > own[1] && runsOn(to + 1)) to--;
  const isFree = (row: TextRow | undefined): row is TextRow => row !== undefined && !others.some((other) => holds(other, drawn.page, row));
  const name = rows[own[0]]?.lines[0];
  const isName = ([line]: TextRow['lines']): boolean => name !== undefined && line !== undefined && styleOf(line) === styleOf(name) && mayName(book, line) && normKey(line.text) !== normKey(name.text);
  let [first, last] = own;
  while (first > from && isFree(rows[first - 1])) first--;
  while (last < to && isFree(rows[last + 1]) && !isName(rows[last + 1]?.lines ?? [])) last++;
  return [...rows.slice(first, own[0]), ...rows.slice(own[1] + 1, last + 1)];
}

/** `frame`, which the box `drawn` was fitted to, with the lines whole in that box that no statblock of `others` has. */
export function withWholeLines(book: BoxBook, drawn: BoxedStatblock, frame: BoxedStatblock, others: readonly BoxedStatblock[]): BoxedStatblock {
  return { ...frame, parts: frame.parts.map((part) => ({ page: part.page, rect: drawn.parts.flatMap((each) => rowsBeside(book, each, part, [...others, { parts: frame.parts.filter((other) => other !== part) }])).reduce((rect, { box }) => unionRect(rect, [rect[0], box[1] - ROOM, rect[2], box[3] + ROOM]), part.rect) })) };
}
