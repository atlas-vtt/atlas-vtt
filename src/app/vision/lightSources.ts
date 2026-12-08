import { lightList, readEmission } from '../lighting/lightingObjects';
import type { TokenEntity } from '../types';
import type { LightEmission, LightSource } from '../types/lightingTypes';
import { isLightOn } from '../lighting/lightActivity';
import { beamInner, beamOf } from '../lighting/lightBeam';
import { tokenFacing } from './visionCone';
import { gameUnitsToWorld, type UnitScale } from '../lighting/lightingUnits';
import { MIN_SOFTNESS, TINT_TO_WHITE, softEdge } from '../lighting/lightingConstants';
import { srgbToLinear } from '../lighting/srgb';
import { measureLights, type KeptLights } from '../measure/measureLights';
import { kindOf } from './sight';
import { ambientAt } from './lightLevels';
import type { AmbientLight } from './sight';
import type { EngineLight } from '../pixi/lighting/engine/types';
import type { Point } from '../types/visionTypes';

/** A light that shines right now: placed on the map, carried by a token or given by a kept area. */
export interface ActiveLight {
  /** `light:<id>`, `token:<id>` or `measure:<id>`, stable while the light exists. */
  key: string;
  x: number;
  y: number;
  emission: LightEmission;
  /** Where a light that shines one way faces: the placed light's rotation, or where the token carrying it looks (`tokenFacing`). */
  rotation?: number;
  /** A light that glows from an area (a placed light's `LightSource.area`, a kept square or line): its corners; `x`, `y` are its middle. */
  area?: readonly Point[];
}

/**
 * The lights that shine under `ambient` light: placed ones that are switched on and, where they
 * follow the ambient light, awake (`isLightOn`), those tokens carry, and those the kept areas of
 * the level give (`kept`, `measureLights`: an aura's from its token as `tokens` has it). Both the
 * picture and the rule are built from this list, so a sleeping lamp lights neither.
 */
export function activeLights(lights: Record<string, LightSource>, tokens: Record<string, TokenEntity>, ambient: number | AmbientLight = 0, kept?: KeptLights): ActiveLight[] {
  const active: ActiveLight[] = [];
  for (const light of lightList(lights)) {
    // The ambient light where the light stands (an area light's middle): that of a zone around it, else the scene's.
    if (!isLightOn(light, typeof ambient === 'number' ? ambient : ambientAt(light, ambient))) continue;
    active.push({ key: `light:${light.id}`, x: light.x, y: light.y, emission: light.emission, ...(light.area ? { area: light.area } : turned(light.rotation)) });
  }
  for (const token of Object.values(tokens)) {
    const carried = readEmission(token.light);
    if (carried) active.push({ key: `token:${token.id}`, x: token.x, y: token.y, emission: carried, rotation: tokenFacing(token.rotation) });
  }
  if (kept) active.push(...measureLights(kept, tokens));
  return active;
}

function turned(rotation: number | undefined): Pick<ActiveLight, 'rotation'> {
  return rotation === undefined ? {} : { rotation };
}

/**
 * A light in world pixels for the engine; its colour mixed towards white and linearised. A
 * light with an angle gets its cone (`beamOf`, facing as a token's sight does), with half a cell
 * around it lit all around: the space of whoever carries it. An area light has its area
 * (`surface`) instead, and neither beam nor flame of its own.
 */
export function engineLight(light: ActiveLight, scale: UnitScale): EngineLight {
  const { emission } = light;
  const cone = beamOf(light, scale.cellSize / 2);
  const inner = beamInner(emission);
  // A darkness has one radius, its dim one: nothing in it is bright.
  const bright = emission.darkness ? 0 : gameUnitsToWorld(Math.max(0, emission.bright), scale);
  const dim = Math.max(bright, gameUnitsToWorld(Math.max(0, emission.dim), scale));
  return {
    key: light.key,
    x: light.x,
    y: light.y,
    bright,
    dim,
    // Every light casts soft edges, however small its flame is set: at least a share of its reach.
    flame: Math.max(gameUnitsToWorld(emission.sourceRadius ?? 1, scale), dim * MIN_SOFTNESS),
    color: tintedLinear(emission.color),
    intensity: emission.intensity,
    // Darkness does not flicker: its edge is where the rules end it.
    animation: emission.darkness ? 'none' : emission.animation,
    ...kindOf({ ...(emission.darkness && { darkness: true }), ...(emission.priority !== undefined && { priority: emission.priority }), ...(cone && { cone }) }),
    ...(cone && { edge: softEdge(dim) }),
    ...(cone && inner !== undefined && { inner: (inner * Math.PI) / 180 }),
    ...(light.area && !emission.darkness && { surface: light.area }),
  };
}

/** `#rrggbb`, as `readEmission` hands every light's colour, mixed towards white and linearised. */
function tintedLinear(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  // PIXI's Color kept each channel in single precision; rounding the same way keeps every light's colour to the last bit.
  const linear = (channel: number): number => srgbToLinear(1 + (Math.fround(channel / 255) - 1) * TINT_TO_WHITE);
  return [linear((value >> 16) & 0xff), linear((value >> 8) & 0xff), linear(value & 0xff)];
}
