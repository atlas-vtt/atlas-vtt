import { LIGHT_LEVELS, lightFade } from '../../../../lighting/lightingConstants';
import { clamp } from '../../../../utils/math';
import type { Point } from '../../../../types/visionTypes';
import type { EngineLight } from '../../../lighting/engine/types';

/** The way light falls on a token where no light of the scene says otherwise: from the top left of the map. */
export const SUN_FALL = [0.6, 0.8] as const;

/** What lights a scene, as a token asks for it: the lights as the lighting engine draws them, and the light that is there without them. */
export interface SceneLights {
  readonly lights: readonly EngineLight[];
  /** 0 for pitch dark to 1 for daylight. */
  readonly ambientAt: (point: Point) => number;
}

/** A light that shapes a token: where it stands from the token's middle in token radii, along the map, and its share of the light there. */
export interface Lamp {
  readonly x: number;
  readonly y: number;
  readonly share: number;
  /** Its hue, the strongest channel at 1. */
  readonly colour: readonly [number, number, number];
}

export interface TokenLight {
  /** The share of the light from nowhere, which falls as `SUN_FALL` does. */
  readonly sun: number;
  /** The way shadows fall and how long they are: 1 for a light from far aside, 0 for one from straight above or from everywhere. */
  readonly fall: readonly [number, number];
  /** At most `MAX_LAMPS`, the strongest first. */
  readonly lamps: readonly Lamp[];
}

export const MAX_LAMPS = 2;
/** How high a light hangs over a token, in token radii: one right over it lights it from above, not from aside. */
export const LAMP_HEIGHT = 1.1;
/** How far around the edge of a light's reach a token is partly in it, in token radii. */
const EDGE = 0.6;
/** Light everyone has: in a dark that only a sense sees through, tokens keep the shape daylight gives them. */
const LEAST = 0.01;

export const DAYLIGHT: TokenLight = Object.freeze({ sun: 1, fall: SUN_FALL, lamps: [] });

/** The point of the segment from `a` to `b` nearest to `p`. */
function nearestOn(p: Point, a: Point, b: Point): Point {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return { x: a.x + dx * along, y: a.y + dy * along };
}

/** The point of `polygon`'s outline nearest to `p`, how far it is, and whether `p` lies inside. */
function outlineFrom(p: Point, polygon: readonly Point[]): { point: Point; distance: number; inside: boolean } {
  let point = p;
  let distance = Infinity;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = [polygon[j]!, polygon[i]!];
    const near = nearestOn(p, a, b);
    const away = Math.hypot(near.x - p.x, near.y - p.y);
    if (away < distance) [point, distance] = [near, away];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return { point, distance, inside };
}

/** How much of a token of `radius` at `at` a light reaches: none beyond its area and all well inside, whatever walls shape it. */
function reached(area: readonly Point[] | undefined, at: Point, radius: number): number {
  if (!area || area.length < 3) return 1;
  const { distance, inside } = outlineFrom(at, area);
  const t = clamp((inside ? distance : -distance) / (2 * EDGE * radius) + 0.5, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Where `light` shines from as seen from `at`: its middle, or the nearest of what glows. */
function sourceOf(light: EngineLight, at: Point): Point {
  if (!light.surface || light.surface.length < 3) return light;
  const { point, inside } = outlineFrom(at, light.surface);
  return inside ? at : point;
}

const luminance = ([r, g, b]: readonly [number, number, number]): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function hue([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const most = Math.max(r, g, b, 1e-6);
  // As the eye sees it, like the art it falls on: the engine's colours are linear.
  return [(r / most) ** (1 / 2.2), (g / most) ** (1 / 2.2), (b / most) ** (1 / 2.2)];
}

/**
 * The light that shapes a token of `radius` world pixels at `at`. Nothing in it jumps as a token or a light moves: a
 * light comes in over the edge of its area and with its fade, and one that gives way to a stronger has faded to nothing
 * by then, since each counts only by what it has over the strongest left out.
 */
export function lightOn({ lights, ambientAt }: SceneLights, at: Point, radius: number): TokenLight {
  const reaching: { strength: number; x: number; y: number; light: EngineLight }[] = [];
  for (const light of lights) {
    if (light.darkness) continue;
    const from = sourceOf(light, at);
    const [x, y] = [(from.x - at.x) / radius, (from.y - at.y) / radius];
    const distance = Math.hypot(from.x - at.x, from.y - at.y);
    if (distance >= light.dim) continue;
    const strength = light.intensity * LIGHT_LEVELS.bright * luminance(light.color) * lightFade(light.bright, light.dim, distance);
    const here = strength > 0 ? strength * reached(light.area, at, radius) : 0;
    if (here > 0) reaching.push({ strength: here, x, y, light });
  }
  if (reaching.length === 0) return DAYLIGHT;
  reaching.sort((a, b) => b.strength - a.strength);
  const ambient = ambientAt(at) + LEAST;
  const all = reaching.reduce((sum, { strength }) => sum + strength, ambient);
  const leftOut = reaching[MAX_LAMPS]?.strength ?? 0;
  const lamps = reaching.slice(0, MAX_LAMPS).map(({ strength, x, y, light }): Lamp => ({ x, y, share: (strength - leftOut) / all, colour: hue(light.color) }));
  const sun = ambient / all;
  const fall: [number, number] = [SUN_FALL[0] * sun, SUN_FALL[1] * sun];
  for (const { x, y, share } of lamps) {
    const away = Math.hypot(x, y, LAMP_HEIGHT);
    fall[0] -= (x / away) * share;
    fall[1] -= (y / away) * share;
  }
  return { sun, fall, lamps };
}
