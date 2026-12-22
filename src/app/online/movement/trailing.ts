import type { WayLimit, WayRules } from './dragWay.ts';
import type { Point } from './wallCollision.ts';

const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** How far one who comes along got, and the way it took there. */
export interface Trailed {
  readonly at: Point;
  readonly path: readonly Point[];
}

/** The first `length` pixels of a polyline. */
function firstPart(line: readonly Point[], length: number): Point[] {
  const part = [line[0]!];
  let left = length;
  for (let index = 1; index < line.length; index += 1) {
    const [from, to] = [line[index - 1]!, line[index]!];
    const leg = apart(from, to);
    if (leg >= left) {
      if (left > 0) part.push({ x: from.x + ((to.x - from.x) * left) / leg, y: from.y + ((to.y - from.y) * left) / leg });
      return part;
    }
    part.push(to);
    left -= leg;
  }
  return part;
}

const lengthOf = (line: readonly Point[]): number => line.slice(1).reduce((sum, point, index) => sum + apart(line[index]!, point), 0);

/**
 * Where a token that follows another comes to, the leader having gone along `path`: it walks from
 * `start` to the first point of that path it reaches and on along it, and stays `gap` pixels behind
 * the leader. It never goes through a wall: a leg of the path one stands in ends its way. With a
 * `limit` it goes no farther than it may still go, and never more than `most` pixels. Null where it stays.
 */
export function trailBehind(start: Point, path: readonly Point[], gap: number, rules: Pick<WayRules, 'reaches' | 'snap' | 'cell'>, limit: WayLimit | null = null, most = Number.POSITIVE_INFINITY): Trailed | null {
  const joins = path.findIndex((point) => rules.reaches(start, point));
  if (joins < 0) return null;
  const line = [start];
  for (const point of path.slice(joins)) {
    if (!rules.reaches(line.at(-1)!, point)) break;
    line.push(point);
  }
  // Behind a leader it could not keep up with it goes to where the wall stopped it, and no nearer than the gap.
  const missed = path.at(-1)!;
  const end = line.at(-1)!;
  let length = Math.min(most, lengthOf(line) - Math.max(0, gap - apart(end, missed)));
  const cost = (part: number): number => limit?.cost(firstPart(line, part).map((point) => rules.snap(point))) ?? 0;
  const step = rules.cell / 2;
  while (limit !== null && length > 0 && cost(length) > limit.left + 1e-6) length -= step;
  if (!(length > 1)) return null;
  const way = firstPart(line, length);
  return { at: way.at(-1)!, path: way };
}
