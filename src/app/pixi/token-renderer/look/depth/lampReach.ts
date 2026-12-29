import { lightGiven } from '../../../../lighting/lightGiven';
import type { Point } from '../../../../types/visionTypes';
import type { WallSegment } from '../../../../types/wallTypes';
import { clamp, lerp } from '../../../../utils/math';
import { inBox, polygonBox } from '../../../../vision/polygonBounds';
import { pointInPolygon } from '../../../../vision/visibility';
import { sameLight } from '../../../lighting/engine/SceneMaps';
import { EDGE, eased, overEdge, standingIn } from './lightEdge';
import type { EngineLight, EngineZone } from '../../../lighting/engine/types';

/** The point of `outline` nearest to `p`, how far it is, and whether `p` lies inside. */
export function outlineFrom(p: Point, outline: readonly Point[]): { point: Point; distance: number; inside: boolean } {
  const px = p.x;
  const py = p.y;
  let x = px;
  let y = py;
  let distance = Infinity;
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j]!;
    const b = outline[i]!;
    const ax = a.x, ay = a.y, bx = b.x, by = b.y;
    if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
    if (distance < Infinity) {
      if ((ax < bx ? ax : bx) - px >= distance) continue;
      if (px - (ax > bx ? ax : bx) >= distance) continue;
      if ((ay < by ? ay : by) - py >= distance) continue;
      if (py - (ay > by ? ay : by) >= distance) continue;
    }
    const dx = bx - ax;
    const dy = by - ay;
    const along = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const nx = ax + dx * along;
    const ny = ay + dy * along;
    const away = Math.hypot(nx - px, ny - py);
    if (away < distance) {
      x = nx;
      y = ny;
      distance = away;
    }
  }
  return { point: { x, y }, distance, inside };
}

/** Distance from `p` to the nearest point of `outline`, or `limit` when every edge lies at least `limit` away. */
export function outlineDistanceWithin(p: Point, outline: readonly Point[], limit: number): number {
  const px = p.x;
  const py = p.y;
  let distance = limit;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j]!;
    const b = outline[i]!;
    const ax = a.x, ay = a.y, bx = b.x, by = b.y;
    if ((ax < bx ? ax : bx) - px >= distance) continue;
    if (px - (ax > bx ? ax : bx) >= distance) continue;
    if ((ay < by ? ay : by) - py >= distance) continue;
    if (py - (ay > by ? ay : by) >= distance) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const along = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const away = Math.hypot(ax + dx * along - px, ay + dy * along - py);
    if (away < distance) distance = away;
  }
  return distance;
}

/** Nearest point of `outline` strictly closer than `limit` to `p`, or null when every edge lies at least `limit` away. */
export function nearestOutlineWithin(p: Point, outline: readonly Point[], limit: number): { point: Point; distance: number } | null {
  const px = p.x;
  const py = p.y;
  let distance = limit;
  let x = px;
  let y = py;
  let found = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j]!;
    const b = outline[i]!;
    const ax = a.x, ay = a.y, bx = b.x, by = b.y;
    if ((ax < bx ? ax : bx) - px >= distance) continue;
    if (px - (ax > bx ? ax : bx) >= distance) continue;
    if ((ay < by ? ay : by) - py >= distance) continue;
    if (py - (ay > by ? ay : by) >= distance) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const along = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const nx = ax + dx * along;
    const ny = ay + dy * along;
    const away = Math.hypot(nx - px, ny - py);
    if (away < distance) {
      x = nx;
      y = ny;
      distance = away;
      found = true;
    }
  }
  return found ? { point: { x, y }, distance } : null;
}

/** A light as it reaches a token. */
export interface Reach {
  /** How much light it gives the token, before its colour: its middle, or near the light's edge the part of it that is lit. */
  readonly given: number;
  /** How far the token is in its light: 0 once none of it stands in it or a wall is between, 1 where all of it does. */
  readonly within: number;
  /** Where it shines from. */
  readonly from: Point;
}

/**
 * The shore of what glows as it shines on a token: from the middle of all of it the token has a clear line to, near parts
 * counting most, so the light turns with the token and never flips from one shore to another; and the share of it all that
 * is. A part comes in with how far the token is past the wall that hides it.
 */
function shoreOver(parts: NonNullable<EngineLight['parts']>, at: Point, radius: number): { from: Point; share: number } {
  let x = 0, y = 0, seen = 0, all = 0;
  const edge = EDGE * radius;
  const edgeSq = edge * edge;
  const px = at.x;
  const py = at.y;
  for (let i = 0; i < parts.length; i++) {
    const { origin, polygon } = parts[i]!;
    const ox = origin.x - px;
    const oy = origin.y - py;
    const denom = ox * ox + oy * oy + edgeSq;
    const weight = 1 / (denom * denom);
    all += weight;
    if (!inBox(at, polygonBox(polygon)) || !pointInPolygon(at, polygon)) continue;
    const counted = weight * eased(outlineDistanceWithin(at, polygon, edge) / edge);
    x += origin.x * counted;
    y += origin.y * counted;
    seen += counted;
  }
  return seen > 0 ? { from: { x: x / seen, y: y / seen }, share: seen / all } : { from: at, share: 0 };
}

/** How `light` reaches a token of `radius` at `at` among `walls`, drawn on a light map of `texel` world pixels; null where none of it falls on the token. */
export function reachOn(light: EngineLight, at: Point, radius: number, texel: number, walls: readonly WallSegment[] = []): Reach | null {
  if (!light.surface) return lampOn(light, at, radius, texel, walls);
  const edge = EDGE * radius;
  const given = lightGiven(light, at, texel);
  if (given <= 0) return null;
  if (!light.parts || (inBox(at, polygonBox(light.surface)) && pointInPolygon(at, light.surface))) return { given, within: 1, from: at };
  const { from, share } = shoreOver(light.parts, at, radius);
  // On the shore it shines from below the token already, as it does further in.
  const off = eased(outlineDistanceWithin(at, light.surface, 2 * edge) / (2 * edge));
  return { given, within: Math.min(1, 2 * share), from: { x: lerp(at.x, from.x, off), y: lerp(at.y, from.y, off) } };
}

/** The same of a light that shines from one place. */
function lampOn(light: EngineLight, at: Point, radius: number, texel: number, walls: readonly WallSegment[]): Reach | null {
  const dx = at.x - light.x;
  const dy = at.y - light.y;
  const reach = light.dim + radius;
  if (Math.abs(dx) >= reach || Math.abs(dy) >= reach) return null;
  const { area, ...lamp } = light;
  if (area && area.length > 2) {
    const { within, lit } = standingIn(area, at, radius, walls);
    const given = within > 0 ? lightGiven(lit === at ? light : lamp, lit, texel) : 0;
    return given > 0 ? { given, within, from: light } : null;
  }
  const away = Math.hypot(dx, dy);
  if (away >= reach) return null;
  // Asked as far in as the lit part of the token lies.
  const nearer = Math.min(1, Math.max(0, light.dim - 0.7 * radius) / Math.max(away, 1e-6));
  const given = lightGiven(light, { x: light.x + dx * nearer, y: light.y + dy * nearer }, texel);
  return given > 0 ? { given, within: overEdge(light.dim - away, radius), from: light } : null;
}

const NO_WALLS: readonly WallSegment[] = [];

interface KeptReach {
  light: EngineLight;
  reach: Reach | null;
  stamp: number;
  order: number;
}

/** Cached ambient level at a token's place while the scene's ambient, zones and walls stay. */
export interface AmbientMemo {
  readonly ambient: number;
  readonly ambientColor: string | undefined;
  readonly zones: readonly EngineZone[] | undefined;
  readonly walls: readonly WallSegment[] | undefined;
  readonly value: number;
}

/** How the lights reach one token, kept while it and they stay: a torch carried through a scene asks nothing of the others, and lava takes about a millisecond to ask. */
export class Reaches {
  private readonly known = new Map<string, KeptReach>();
  private x = NaN;
  private y = NaN;
  private radius = NaN;
  private texel = NaN;
  private walls: readonly WallSegment[] = NO_WALLS;
  private stamp = 0;
  ambientMemo: AmbientMemo | null = null;
  darknessMemo: readonly number[] = [];
  resultMemo: unknown = null;

  /** Syncs `reachOn` in place for a token at one place and reports whether any light reaching it changed. */
  sync(lights: readonly EngineLight[], at: Point, radius: number, texel: number, walls: readonly WallSegment[] = NO_WALLS): boolean {
    let changed = false;
    if (at.x !== this.x || at.y !== this.y || radius !== this.radius || texel !== this.texel || walls !== this.walls) {
      this.known.clear();
      this.ambientMemo = null;
      this.darknessMemo = [];
      this.resultMemo = null;
      this.x = at.x;
      this.y = at.y;
      this.radius = radius;
      this.texel = texel;
      this.walls = walls;
      changed = true;
    }
    const stamp = ++this.stamp;
    let seen = 0;
    for (let i = 0; i < lights.length; i++) {
      const light = lights[i]!;
      if (light.darkness) continue;
      const order = seen++;
      const kept = this.known.get(light.key);
      if (kept && sameLight(kept.light, light)) {
        // Of two as strong as each other the first counts as the stronger.
        if (kept.order !== order && kept.reach !== null) changed = true;
        kept.order = order;
        kept.stamp = stamp;
        continue;
      }
      const reach = reachOn(light, at, radius, texel, walls);
      if (kept) {
        if (kept.reach !== null || reach !== null) changed = true;
        kept.light = light;
        kept.reach = reach;
        kept.order = order;
        kept.stamp = stamp;
      } else {
        if (reach !== null) changed = true;
        this.known.set(light.key, { light, reach, order, stamp });
      }
    }
    if (this.known.size > seen) {
      for (const [key, entry] of this.known) {
        if (entry.stamp !== stamp) {
          if (entry.reach !== null) changed = true;
          this.known.delete(key);
        }
      }
    }
    return changed;
  }

  /** The reach synced for `key` by the latest `sync` call. */
  reach(key: string): Reach | null {
    return this.known.get(key)?.reach ?? null;
  }

  /** `reachOn` for a token at one place, for each of `lights` in turn; lights that are gone are forgotten. */
  of(lights: readonly EngineLight[], at: Point, radius: number, texel: number): (light: EngineLight) => Reach | null {
    this.sync(lights, at, radius, texel);
    return ({ key }) => this.known.get(key)?.reach ?? null;
  }
}
