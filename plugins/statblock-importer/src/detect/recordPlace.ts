import { unionAll, type Rect } from '../geometry/rect';
import type { SpanId } from '../pipeline/analysisTypes';
import type { BookLine, StatRecord } from './detectTypes';

/**
 * Where a record stands on the page its name is on, as a book view frames it: the box around its
 * lines in the name's column, the box around its lines that go on elsewhere on that page, and where
 * each span of those lines stands, so a value can be shown where it was read. Lines on later pages
 * are not boxed: the page a statblock is shown on is its first. Pure.
 */

/** A span's box, and the line it is in by its index in the book's line stream. */
export interface SpanPlace {
  readonly line: number;
  readonly box: Rect;
}

export interface RecordPlace {
  readonly page: number;
  readonly rect: Rect;
  readonly continuation?: Rect;
  readonly spans: Readonly<Record<SpanId, SpanPlace>>;
}

/** Points of room around the lines, so the box takes in their ink. */
const ROOM = 2;

function grown([x0, y0, x1, y1]: Rect): Rect {
  return [x0 - ROOM, y0 - ROOM, x1 + ROOM, y1 + ROOM];
}

export function recordPlace(lines: readonly BookLine[], record: StatRecord): RecordPlace {
  const { page, bbox } = record.anchor;
  const name = lines[record.nameLines[0] ?? -1];
  const onPage = [...record.nameLines, ...record.lines].map((index) => lines[index]).filter((line): line is BookLine => line?.page === page);
  const inColumn = onPage.filter((line) => line.region === name?.region);
  const elsewhere = unionAll(onPage.filter((line) => line.region !== name?.region).map((line) => line.bbox));
  const rect = unionAll(inColumn.map((line) => line.bbox)) ?? bbox;
  const spans: Record<SpanId, SpanPlace> = {};
  for (const line of onPage) for (const span of line.spans) spans[span.id] = { line: line.index, box: span.bbox };
  return { page, rect: grown(rect), ...(elsewhere ? { continuation: grown(elsewhere) } : {}), spans };
}
