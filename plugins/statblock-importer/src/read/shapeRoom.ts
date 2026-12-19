/**
 * The room a highlight's shape leaves around its text, so no letter touches its edge: at the sides of every line, so a
 * letter at a step has it too, and above its first line and below its last. Never past halfway to what else is marked
 * beside it, so two shapes that lie side by side meet and do not overlap, as two would read darker where they did.
 */

/** A box in page points: a line's, a row of a shape, or another highlight's. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The room, as shares of the run's lowest line's height. */
export interface Room {
  readonly side: number;
  readonly end: number;
}

/** More at the sides than above and below, as text reads: a quarter of a line beside it, an eighth above and below. */
export const ROOM: Room = { side: 0.25, end: 0.125 };

export const NO_ROOM: Room = { side: 0, end: 0 };

/** Half the gap to the nearest of `others` that lies on `side` of `row` and shares its height (sides) or its width (ends). */
function halfway(row: Box, others: readonly Box[], side: 'left' | 'right' | 'up' | 'down'): number {
  let room = Infinity;
  for (const other of others) {
    const across = side === 'left' || side === 'right' ? Math.min(row.y1, other.y1) - Math.max(row.y0, other.y0) : Math.min(row.x1, other.x1) - Math.max(row.x0, other.x0);
    if (across <= 0) continue;
    const gap = side === 'left' ? row.x0 - other.x1 : side === 'right' ? other.x0 - row.x1 : side === 'up' ? row.y0 - other.y1 : other.y0 - row.y1;
    if (gap >= 0) room = Math.min(room, gap / 2);
  }
  return room;
}

/**
 * The rows of a run (meeting one another already) with room around them: each row's sides out by `room.side` of
 * `lineHeight`, the first row's top up and the last row's bottom down by `room.end`, each no further than halfway to
 * the nearest of `others`.
 */
export function roomed(rows: readonly Box[], lineHeight: number, room: Room, others: readonly Box[]): Box[] {
  const side = room.side * lineHeight;
  const end = room.end * lineHeight;
  if (side === 0 && end === 0) return rows.map((row) => ({ ...row }));
  // Only what lies within twice the room of the run can stop it, as the room goes halfway to it at most.
  const reach = 2 * Math.max(side, end);
  const x0 = Math.min(...rows.map((row) => row.x0)) - reach;
  const x1 = Math.max(...rows.map((row) => row.x1)) + reach;
  const y0 = (rows[0]?.y0 ?? 0) - reach;
  const y1 = (rows.at(-1)?.y1 ?? 0) + reach;
  const near = others.filter((other) => other.x1 >= x0 && other.x0 <= x1 && other.y1 >= y0 && other.y0 <= y1);
  return rows.map((row, at) => ({
    x0: row.x0 - Math.min(side, halfway(row, near, 'left')),
    x1: row.x1 + Math.min(side, halfway(row, near, 'right')),
    y0: at === 0 ? row.y0 - Math.min(end, halfway(row, near, 'up')) : row.y0,
    y1: at === rows.length - 1 ? row.y1 + Math.min(end, halfway(row, near, 'down')) : row.y1,
  }));
}
