import { lightLineClear } from '../../../../lighting/lightLineClear';
import type { Point } from '../../../../types/visionTypes';
import type { WallSegment } from '../../../../types/wallTypes';
import { clamp } from '../../../../utils/math';
import { inBox, polygonBox } from '../../../../vision/polygonBounds';
import { pointInPolygon } from '../../../../vision/visibility';

/** How far inside the edge of a light's reach a token is wholly in it, in token radii. */
export const EDGE = 0.35;
/** How far in from the edge, in token radii, the light is asked that falls on the part of a token that stands in it. */
const PART = 0.7;

export const eased = (value: number): number => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

/** How much of a light a token of `radius` has whose middle lies `inside` world pixels within its open edge, less than 0 past it: none once all of the token has left it. */
export const overEdge = (inside: number, radius: number): number => eased((inside / radius + 1) / (1 + EDGE));

/** How a token stands in the area a light falls on. */
export interface Standing {
  /** How far it is in the light, 0 to 1. */
  readonly within: number;
  /** Where to ask how strong the light on it is: its middle, or near an open edge a place within the lit part of it. */
  readonly lit: Point;
}

interface Near { readonly x: number; readonly y: number; readonly away: number; readonly nx: number; readonly ny: number }

/** The nearest point of each edge of `outline` that comes within `limit` of `at`, nearest first. */
function edgesNear(outline: readonly Point[], at: Point, limit: number): Near[] {
  const near: Near[] = [];
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j]!;
    const b = outline[i]!;
    if (Math.min(a.x, b.x) - at.x >= limit || at.x - Math.max(a.x, b.x) >= limit || Math.min(a.y, b.y) - at.y >= limit || at.y - Math.max(a.y, b.y) >= limit) continue;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const long = Math.hypot(dx, dy);
    if (long === 0) continue;
    const along = clamp(((at.x - a.x) * dx + (at.y - a.y) * dy) / (long * long), 0, 1);
    const [x, y] = [a.x + dx * along, a.y + dy * along];
    const away = Math.hypot(x - at.x, y - at.y);
    if (away < limit) near.push({ x, y, away, nx: -dy / long, ny: dx / long });
  }
  return near.sort((a, b) => a.away - b.away);
}

/**
 * How a token of `radius` at `at` stands in the light that falls on `outline`. Where nothing but the light's own end or a
 * shadow's bounds it, the token leaves it bit by bit, as what is seen of it on the map does. A wall ends it: the light
 * past one tells a token nothing, and what it has eases to nothing toward the wall, so none jumps as it is moved through.
 */
export function standingIn(outline: readonly Point[], at: Point, radius: number, walls: readonly WallSegment[]): Standing {
  const inside = inBox(at, polygonBox(outline)) && pointInPolygon(at, outline);
  const close = EDGE * radius;
  const beyond = Math.max(1, 0.04 * radius);
  let open: Near | null = null;
  let walled = Infinity;
  for (const edge of edgesNear(outline, at, inside ? PART * radius : radius)) {
    if (open && edge.away >= close) break;
    // Across the edge the way the token looks at it, or straight across where it stands on it.
    const [ux, uy] = edge.away > 1e-3 ? [(edge.x - at.x) / edge.away, (edge.y - at.y) / edge.away] : [edge.nx, edge.ny];
    const before = { x: edge.x - ux * beyond, y: edge.y - uy * beyond };
    if (!lightLineClear(walls, before, { x: edge.x + ux * beyond, y: edge.y + uy * beyond })) walled = Math.min(walled, edge.away);
    else if (!open && (edge.away <= beyond || lightLineClear(walls, at, before))) open = edge;
  }
  const past = eased(walled / close);
  if (!open) return { within: inside ? past : 0, lit: at };
  const within = overEdge(inside ? open.away : -open.away, radius) * past;
  const deep = PART * radius;
  if (inside && open.away >= deep) return { within, lit: at };
  let [ix, iy] = open.away > 1e-3 ? [(at.x - open.x) / open.away, (at.y - open.y) / open.away] : [open.nx, open.ny];
  const inward = open.away > 1e-3 ? inside : pointInPolygon({ x: open.x + ix, y: open.y + iy }, outline);
  if (!inward) [ix, iy] = [-ix, -iy];
  return { within, lit: { x: open.x + ix * deep, y: open.y + iy * deep } };
}
