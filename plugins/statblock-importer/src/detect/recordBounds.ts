import { LARGER_LINE_PT, RECORD_GAP_LINES } from '../rules/thresholds';
import type { BookLine } from './detectTypes';

/**
 * Where a record ends (§6.3): at the next record's name, at the end of the box it starts in, at a
 * section head (a line larger than the name, followed by no labels before the next start), or after
 * the page after its own.
 */

/** A record's body reaches at most this many pages past its name. */
const MAX_PAGES_AFTER = 1;
/** Below a box a card's text goes on at most this many line heights under the line above (1.4 em in the corpus). */
const OVERFLOW_PARAGRAPH_LINES = 2;
/** Text after a framed statblock starts outside the frame's inner edge (7 pt to the left in the corpus). */
const SAME_EDGE_PT = 2;

export interface Bounds {
  readonly lines: number[];
  readonly endReason: string;
}

export function sectionHead(line: BookLine, nameSize: number, isName: (line: BookLine) => boolean): boolean {
  return line.size > nameSize + LARGER_LINE_PT && isName(line);
}

/**
 * Lines of a card the page layout left outside its box (text set beside the art, which
 * the box does not cover): on the box's page, in no box, within its width, before the next record,
 * and either level with the box or going on below it as the body does (same left edge, at most a
 * paragraph gap from the line above). They join the body in their place from top to bottom; a card
 * read in two columns keeps its order and takes them at its end. Text under a framed statblock
 * starts on another edge or further down, and stays out.
 */
function withStrays(lines: readonly BookLine[], body: readonly number[], from: number, nextStart: number, name: BookLine): number[] {
  const box = name.regionBox;
  const edges = body.map((index) => lines[index]?.bbox[0] ?? -1);
  const candidates: BookLine[] = [];
  for (let index = from; index < nextStart; index++) {
    const line = lines[index];
    if (!line || line.page !== name.page) break;
    const centre = (line.bbox[0] + line.bbox[2]) / 2;
    if (line.container === null && centre >= box[0] && centre <= box[2] && edges.some((edge) => Math.abs(edge - line.bbox[0]) <= SAME_EDGE_PT)) candidates.push(line);
  }
  const strays: number[] = [];
  let bottom = Math.max(...body.map((index) => lines[index]?.bbox[3] ?? 0));
  for (const line of [...candidates].sort((a, b) => a.bbox[1] - b.bbox[1])) {
    const level = (line.bbox[1] + line.bbox[3]) / 2 <= box[3];
    if (!level && line.bbox[1] - bottom > OVERFLOW_PARAGRAPH_LINES * line.size) break;
    strays.push(line.index);
    bottom = Math.max(bottom, line.bbox[3]);
  }
  if (!strays.length) return [...body];
  const all = [...body, ...strays];
  if (all.some((index) => lines[index]?.cardColumn !== undefined)) return all;
  return all.sort((a, b) => (lines[a]?.bbox[1] ?? 0) - (lines[b]?.bbox[1] ?? 0));
}

export function recordBody(
  lines: readonly BookLine[],
  nameLines: readonly number[],
  nextStart: number,
  isName: (line: BookLine) => boolean,
): Bounds {
  const name = lines[nameLines[0] ?? 0];
  const last = nameLines[nameLines.length - 1] ?? 0;
  if (!name) return { lines: [], endReason: 'no name' };
  const body: number[] = [];
  for (let index = last + 1; index < nextStart; index++) {
    const line = lines[index];
    if (!line) break;
    if (line.page > name.page + MAX_PAGES_AFTER) return { lines: body, endReason: 'page' };
    const previous = body.length ? lines[body[body.length - 1] ?? last] : undefined;
    if (name.container !== null && (line.page !== name.page || line.container !== name.container)) {
      return { lines: withStrays(lines, body, index, nextStart, name), endReason: 'box' };
    }
    if (sectionHead(line, name.size, isName)) return { lines: withoutLeadIn(lines, body, isName), endReason: 'heading' };
    // The gap under a name (art between them, a card's banner) is no end.
    if (previous && previous.page === line.page && previous.column === line.column && line.bbox[1] - previous.bbox[3] > RECORD_GAP_LINES * Math.max(line.size, previous.size)) {
      return { lines: body, endReason: 'gap' };
    }
    body.push(index);
  }
  return { lines: withoutLeadIn(lines, body, isName), endReason: 'next' };
}

/**
 * The body without what it took in past its last column or page break where that is only a lead-in
 * to what follows (the next record or a section): short lines of their own, each in a look none of
 * the body's lines before the break has (a heading over the records below, a caption over the next
 * name). A record that goes on past a break goes on in its own looks.
 */
function withoutLeadIn(lines: readonly BookLine[], body: readonly number[], isName: (line: BookLine) => boolean): number[] {
  const last = lines[body[body.length - 1] ?? -1];
  if (!last) return [...body];
  let start = body.length;
  while (start > 0 && lines[body[start - 1] ?? -1]?.page === last.page && lines[body[start - 1] ?? -1]?.column === last.column) start--;
  if (start === 0) return [...body];
  const looks = new Set(body.slice(0, start).map((index) => lines[index]?.look));
  const leadIn = body.slice(start).every((index) => {
    const line = lines[index];
    return line !== undefined && isName(line) && !looks.has(line.look);
  });
  return leadIn ? body.slice(0, start) : [...body];
}
