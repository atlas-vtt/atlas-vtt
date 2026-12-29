import type { BookLine } from '../../../detect/detectTypes';
import { unionAll, type Rect } from '../../../geometry/rect';
import type { BoxPart } from './boxTypes';

/**
 * The text a drawn box stands on, as rows from the top of the page to its foot: the lines of the
 * column the box lies over, those side by side in one row. A box is drawn a little off, so the column
 * is told by the layout: a region the box only grazes is a neighbour's. Sides that cut no line were
 * drawn with care: everything between them is meant. Pure.
 */

export interface TextRow {
  readonly lines: readonly BookLine[];
  readonly box: Rect;
}

export interface BoxColumn {
  readonly page: number;
  /** Every row of the column on the page, top to bottom. */
  readonly rows: readonly TextRow[];
  /** The rows whose middle the box holds: first and last index. */
  readonly from: number;
  readonly to: number;
}

/** The box covers at least this share of a region's width, else it only grazes it. */
const OWN_REGION = 0.4;
/** Two lines overlapping by this share of the lower one's height stand in one row. */
const ONE_ROW = 0.5;

/** A side cuts a line that goes on this far (pt) on both sides of it. */
const CUT = 3;

const mid = (from: number, to: number): number => (from + to) / 2;

function regionShare([x0, , x1]: Rect, line: BookLine): number {
  const [left, , right] = line.regionBox;
  return right > left ? (Math.min(x1, right) - Math.max(x0, left)) / (right - left) : 1;
}

function rowsOf(lines: readonly BookLine[]): TextRow[] {
  const rows: { lines: BookLine[]; box: Rect }[] = [];
  for (const line of [...lines].sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])) {
    const row = rows[rows.length - 1];
    const shared = row ? Math.min(row.box[3], line.bbox[3]) - Math.max(row.box[1], line.bbox[1]) : 0;
    if (row && shared >= ONE_ROW * Math.min(row.box[3] - row.box[1], line.bbox[3] - line.bbox[1])) {
      row.lines.push(line);
      row.box = unionAll([row.box, line.bbox]) ?? row.box;
    } else rows.push({ lines: [line], box: line.bbox });
  }
  return rows.map((row) => ({ ...row, lines: row.lines.sort((a, b) => a.bbox[0] - b.bbox[0]) }));
}

/** The column under `part`; null where it holds no line. `lines` are those of its page. */
export function boxColumn(lines: readonly BookLine[], part: BoxPart): BoxColumn | null {
  const [x0, y0, x1, y1] = part.rect;
  const text = lines.filter((line) => line.text.trim());
  const held = text.filter(({ bbox }) => mid(bbox[0], bbox[2]) >= x0 && mid(bbox[0], bbox[2]) <= x1 && mid(bbox[1], bbox[3]) >= y0 && mid(bbox[1], bbox[3]) <= y1);
  if (held.length === 0) return null;
  const beside = text.some(({ bbox }) => mid(bbox[1], bbox[3]) >= y0 && mid(bbox[1], bbox[3]) <= y1 && [x0, x1].some((side) => bbox[0] < side - CUT && bbox[2] > side + CUT));
  const most = Math.max(...held.map((line) => regionShare(part.rect, line)));
  const enough = beside ? Math.min(OWN_REGION, 0.8 * most) : -Infinity;
  const own = held.filter((line) => regionShare(part.rect, line) >= enough);
  const left = Math.min(...own.map((line) => line.bbox[0]));
  const right = Math.max(...own.map((line) => line.bbox[2]));
  const column = text.filter((line) => {
    const centre = mid(line.bbox[0], line.bbox[2]);
    return regionShare(part.rect, line) >= enough && centre >= left && centre <= right;
  });
  const rows = rowsOf(column);
  const inside = rows.flatMap((row, at) => (mid(row.box[1], row.box[3]) >= y0 && mid(row.box[1], row.box[3]) <= y1 ? [at] : []));
  const [from] = inside;
  const to = inside[inside.length - 1];
  return from === undefined || to === undefined ? null : { page: part.page, rows, from, to };
}
