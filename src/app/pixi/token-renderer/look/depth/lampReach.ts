import { lightGiven } from '../../../../lighting/lightGiven';
import type { Point } from '../../../../types/visionTypes';
import { clamp, lerp } from '../../../../utils/math';
import { inBox, polygonBox } from '../../../../vision/polygonBounds';
import { sameLight } from '../../../lighting/engine/SceneMaps';
import type { EngineLight } from '../../../lighting/engine/types';

/** How far inside the edge of a light's reach a token is wholly in it, in token radii. Never outside: past a wall it would tell of a light nobody sees. */
export const EDGE = 0.35;

export const eased = (value: number): number => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

/** The point of `outline` nearest to `p`, how far it is, and whether `p` lies inside. */
export function outlineFrom(p: Point, outline: readonly Point[]): { point: Point; distance: number; inside: boolean } {
  let [x, y, distance, inside] = [p.x, p.y, Infinity, false];
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [a, b] = [outline[j]!, outline[i]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const [nx, ny] = [a.x + dx * along, a.y + dy * along];
    const away = Math.hypot(nx - p.x, ny - p.y);
    if (away < distance) [x, y, distance] = [nx, ny, away];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return { point: { x, y }, distance, inside };
}

/** A light as it reaches a token. */
export interface Reach {
  /** How much light it gives the token's middle, before its colour. */
  readonly given: number;
  /** How far the token is in its light: 0 at the edge walls and its range leave it, 1 a little further in. */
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
  let [x, y, seen, all] = [0, 0, 0, 0];
  for (const { origin, polygon } of parts) {
    const weight = 1 / ((origin.x - at.x) ** 2 + (origin.y - at.y) ** 2 + (EDGE * radius) ** 2) ** 2;
    all += weight;
    if (!inBox(at, polygonBox(polygon))) continue;
    const { inside, distance } = outlineFrom(at, polygon);
    if (!inside) continue;
    const counted = weight * eased(distance / (EDGE * radius));
    [x, y, seen] = [x + origin.x * counted, y + origin.y * counted, seen + counted];
  }
  return seen > 0 ? { from: { x: x / seen, y: y / seen }, share: seen / all } : { from: at, share: 0 };
}

/** How `light` reaches a token of `radius` at `at`, drawn on a light map of `texel` world pixels; null where it does not reach the token's middle. */
export function reachOn(light: EngineLight, at: Point, radius: number, texel: number): Reach | null {
  const away = Math.hypot(at.x - light.x, at.y - light.y);
  if (!light.surface && away >= light.dim) return null;
  const given = lightGiven(light, at, texel);
  if (given <= 0) return null;
  if (!light.surface) return { given, within: eased((light.area && light.area.length > 2 ? outlineFrom(at, light.area).distance : light.dim - away) / (EDGE * radius)), from: light };
  const shore = outlineFrom(at, light.surface);
  if (!light.parts || shore.inside) return { given, within: 1, from: at };
  const { from, share } = shoreOver(light.parts, at, radius);
  // On the shore it shines from below the token already, as it does further in.
  const off = eased(shore.distance / (2 * EDGE * radius));
  return { given, within: Math.min(1, 2 * share), from: { x: lerp(at.x, from.x, off), y: lerp(at.y, from.y, off) } };
}

/** How the lights reach one token, kept while it and they stay: a torch carried through a scene asks nothing of the others, and lava takes about a millisecond to ask. */
export class Reaches {
  private known = new Map<string, { light: EngineLight; reach: Reach | null }>();
  private place = '';

  /** `reachOn` for a token at one place, for each of `lights` in turn; lights that are gone are forgotten. */
  of(lights: readonly EngineLight[], at: Point, radius: number, texel: number): (light: EngineLight) => Reach | null {
    const place = [at.x, at.y, radius, texel].join();
    const before = place === this.place ? this.known : new Map<string, { light: EngineLight; reach: Reach | null }>();
    this.place = place;
    this.known = new Map(lights.filter(({ darkness }) => !darkness).map((light) => {
      const kept = before.get(light.key);
      return [light.key, kept && sameLight(kept.light, light) ? kept : { light, reach: reachOn(light, at, radius, texel) }];
    }));
    return ({ key }) => this.known.get(key)?.reach ?? null;
  }
}
