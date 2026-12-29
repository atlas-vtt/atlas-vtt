import { lightGiven } from '../../../../lighting/lightGiven';
import { linearColor } from '../../../../lighting/srgb';
import { DEFAULT_AMBIENT_COLOR } from '../../../../lighting/sceneLightingOptions';
import type { Point } from '../../../../types/visionTypes';
import { clamp, lerp } from '../../../../utils/math';
import type { EngineLight, EngineZone } from '../../../lighting/engine/types';

/** The way light falls on a token where no light of the scene says otherwise: from the top left of the map. */
export const SUN_FALL = [0.6, 0.8] as const;

/** What lights a scene, as the lighting engine draws it. */
export interface SceneLights {
  readonly lights: readonly EngineLight[];
  readonly ambient: number;
  readonly ambientColor?: string | undefined;
  readonly zones?: readonly EngineZone[] | undefined;
}

/** A light that shapes a token: where it stands from the token's middle in token radii, along the map, and its share of the light there. */
export interface Lamp {
  /** Its light's key in the scene; null for the many that together shine as one. */
  readonly key: string | null;
  readonly x: number;
  readonly y: number;
  readonly share: number;
  /** Its hue, the strongest channel at 1. */
  readonly colour: readonly [number, number, number];
}

export interface TokenLight {
  /** The share of the light from nowhere, which falls as `SUN_FALL` does. */
  readonly sun: number;
  /** At most `MAX_LAMPS`: the strongest, and last all others as one. */
  readonly lamps: readonly Lamp[];
}

/** Lights that shape a token each by itself, and with them the one all others make together. */
const SINGLE = 2;
export const MAX_LAMPS = SINGLE + 1;
/** How high a light hangs over a token, in token radii: one right over it lights it from above, not from aside. */
export const LAMP_HEIGHT = 1.1;
/** How much higher it hangs for each radius it is away: a far torch would else leave every sunken background in the shade of its ring. */
export const LAMP_RISE = 0.35;
/** How far past a token its shadows reach at most, in token radii: a low light throws them without end. */
export const LAMP_REACH = 1.5;
/** How far inside the edge of a light's reach a token is wholly in it, in token radii. Never outside: past a wall it would tell of a light nobody sees. */
const EDGE = 0.35;
/** Light everyone has: in a dark that only a sense sees through, tokens keep the shape daylight gives them. */
const LEAST = 0.01;

export const DAYLIGHT: TokenLight = Object.freeze({ sun: 1, lamps: [] });

/** The point of `outline` nearest to `p`, how far it is, and whether `p` lies inside. */
function outlineFrom(p: Point, outline: readonly Point[]): { point: Point; distance: number; inside: boolean } {
  let point = p;
  let distance = Infinity;
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [a, b] = [outline[j]!, outline[i]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const near = { x: a.x + dx * along, y: a.y + dy * along };
    const away = Math.hypot(near.x - p.x, near.y - p.y);
    if (away < distance) [point, distance] = [near, away];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return { point, distance, inside };
}

const eased = (value: number): number => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Places around a token's middle that say how much of it what glows reaches. */
const AROUND = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)] as const);

/** How far a token of `radius` at `at`, whose middle `light` reaches, is in its light: 0 at the edge walls and its range leave it, 1 a little further in. */
function within(light: EngineLight, at: Point, radius: number): number {
  if (!light.area || light.area.length < 3) return eased((light.dim - Math.hypot(at.x - light.x, at.y - light.y)) / (EDGE * radius));
  if (!light.surface) return eased(outlineFrom(at, light.area).distance / (EDGE * radius));
  const near = AROUND.filter(([x, y]) => lightGiven(light, { x: at.x + x * EDGE * radius, y: at.y + y * EDGE * radius }) > 0).length;
  return clamp((2 * near) / AROUND.length - 1, 0, 1);
}

/** What a magical darkness leaves at `at`: nothing where it covers the token's middle, all a little outside. */
function leftBy(darkness: EngineLight, at: Point, radius: number): number {
  const away = Math.hypot(at.x - darkness.x, at.y - darkness.y) - darkness.dim;
  if (!darkness.area || darkness.area.length < 3) return eased(away / (EDGE * radius));
  const { distance, inside } = outlineFrom(at, darkness.area);
  return inside ? 0 : eased(Math.max(distance, away) / (EDGE * radius));
}

const luminance = ([r, g, b]: readonly [number, number, number]): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** `colour` with its strongest channel at 1, as the eye sees it, like the art it falls on: the engine's colours are linear. */
function hue([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const most = Math.max(r, g, b, 1e-6);
  return [(r / most) ** (1 / 2.2), (g / most) ** (1 / 2.2), (b / most) ** (1 / 2.2)];
}

/** The light that is at `at` without any lamp: the scene's, and further in than its edge a zone's own. */
function ambientOn({ ambient, ambientColor = DEFAULT_AMBIENT_COLOR, zones = [] }: SceneLights, at: Point, radius: number): number {
  let level = luminance(linearColor(ambientColor, ambient));
  for (const zone of zones) {
    const { distance, inside } = outlineFrom(at, zone.polygon);
    if (inside) level = lerp(level, luminance(linearColor(zone.ambientColor ?? DEFAULT_AMBIENT_COLOR, zone.ambient)), eased(distance / (EDGE * radius)));
  }
  return level;
}

interface Reaching { readonly key: string; readonly strength: number; readonly x: number; readonly y: number; readonly colour: readonly [number, number, number] }

/** What the lights in `reaching` make together, each counted by `strength` at most. */
function together(reaching: readonly Reaching[], most: number, all: number): Lamp | null {
  const sum = [0, 0, 0, 0, 0, 0];
  for (const { strength, x, y, colour } of reaching) {
    const counted = Math.min(strength, most);
    [counted, x * counted, y * counted, ...colour.map((channel) => channel * counted)].forEach((value, i) => { sum[i]! += value; });
  }
  const [strength, x, y, r, g, b] = sum as [number, number, number, number, number, number];
  return strength > 0 ? { key: null, x: x / strength, y: y / strength, share: strength / all, colour: hue([r, g, b]) } : null;
}

/**
 * The light that shapes a token of `radius` world pixels at `at`, as the lighting draws it on the floor there. A light that
 * does not reach the token's middle, by a wall or a magical darkness, tells it nothing. Nothing jumps as a token or a
 * light moves: a light comes in over the edge of its reach, and the strongest count each by what they have over the
 * strongest of the others, with which they share the rest.
 */
export function lightOn(scene: SceneLights, at: Point, radius: number): TokenLight {
  const darkness = scene.lights.filter((light) => light.darkness && Math.hypot(at.x - light.x, at.y - light.y) < light.dim + EDGE * radius);
  const left = darkness.map((dark) => [dark.priority ?? 0, leftBy(dark, at, radius)] as const);
  const reaching: Reaching[] = [];
  /** How little the token is in the light of any: in the dark even a little of a light is most of what there is, so what it gives comes in with this. */
  let outside = 1;
  for (const light of scene.lights) {
    if (light.darkness || (!light.surface && Math.hypot(at.x - light.x, at.y - light.y) >= light.dim)) continue;
    const priority = light.priority ?? 0;
    const swallowed = left.reduce((least, [rank, share]) => (rank >= priority ? Math.min(least, share) : least), 1);
    const given = swallowed > 0 ? luminance(light.color) * lightGiven(light, at) : 0;
    const whole = given > 0 ? swallowed * within(light, at, radius) : 0;
    const strength = given * whole;
    if (strength <= 0) continue;
    outside *= 1 - whole;
    const glowing = light.surface && light.surface.length > 2 ? outlineFrom(at, light.surface) : null;
    const from = glowing ? (glowing.inside ? at : glowing.point) : light;
    reaching.push({ key: light.key, strength, x: (from.x - at.x) / radius, y: (from.y - at.y) / radius, colour: light.color });
  }
  if (reaching.length === 0) return DAYLIGHT;
  reaching.sort((a, b) => b.strength - a.strength);
  const ambient = left.reduce((least, [, share]) => Math.min(least, share), 1) * ambientOn(scene, at, radius) + LEAST;
  const all = reaching.reduce((sum, { strength }) => sum + strength, ambient) / (1 - outside);
  const common = reaching[SINGLE]?.strength ?? 0;
  const lamps = reaching.slice(0, SINGLE).map(({ key, strength, x, y, colour }): Lamp => ({ key, x, y, share: (strength - common) / all, colour: hue(colour) }));
  const others = common > 0 ? together(reaching, common, all) : null;
  const shown = others ? [...lamps, others] : lamps;
  return { sun: shown.reduce((rest, { share }) => rest - share, 1), lamps: shown };
}
