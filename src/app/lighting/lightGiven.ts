import type { EngineLight } from '../pixi/lighting/engine/types';
import type { Point } from '../types/visionTypes';
import { areaDistance } from '../vision/areaReach';
import { inBox, polygonBox } from '../vision/polygonBounds';
import { insidePolygon } from '../vision/polygonIndex';
import { beamEdge, fadeOf, HALO, LIGHT_FADE_MIN, LIGHT_LEVELS, softEdge } from './lightingConstants';

/** The share of a beam `light` gives toward (`dx`, `dy`), `distance` away (`inCone` in the light map's shader, which this mirrors). */
function beamShare({ cone, inner, edge, dim }: EngineLight, dx: number, dy: number, distance: number, texel: number): number {
  if (!cone) return 1;
  const half = cone.angle / 2;
  const along = (dx * Math.cos(cone.facing) + dy * Math.sin(cone.facing)) / Math.max(distance, 1e-4);
  const inside = half - Math.acos(Math.min(1, Math.max(-1, along)));
  const across = inside <= 0 ? 0 : inside < Math.PI / 2 ? distance * Math.sin(inside) : distance;
  const edgeAt = (d: number): number => Math.max(beamEdge(edge ?? softEdge(dim), d, cone.angle, texel), 1e-3);
  const bright = Math.min(inner ?? Infinity, cone.angle) / 2;
  const beam = Math.min(fadeOf(across / edgeAt(distance)), bright < half ? fadeOf(inside / (half - bright)) : 1);
  const apex = cone.apex ?? 0;
  return Math.max(beam, fadeOf((apex - distance) / edgeAt(apex)));
}

/**
 * How much light `light` gives a point it reaches, before its colour, as the light map draws it (`lightMapShader.ts`,
 * which this mirrors) with texels of `texel` world pixels; 0 where it does not reach, behind a wall or past its dim radius.
 */
export function lightGiven(light: EngineLight, at: Point, texel = 1): number {
  const dx = at.x - light.x;
  const dy = at.y - light.y;
  let distance: number;
  if (light.surface && light.area) {
    distance = areaDistance(at, { polygon: light.area, ...(light.parts && { parts: light.parts }) }, light.dim);
    if (distance >= light.dim && distance > 0) return 0;
  } else {
    if (light.dim > 0 && (Math.abs(dx) >= light.dim || Math.abs(dy) >= light.dim)) return 0;
    distance = Math.hypot(dx, dy);
    if (distance >= light.dim && distance > 0) return 0;
    if (light.area && (!inBox(at, polygonBox(light.area)) || !insidePolygon(at, light.area))) return 0;
  }
  const dim = Math.max(light.dim, 1);
  const level = LIGHT_LEVELS.dim + (LIGHT_LEVELS.bright - LIGHT_LEVELS.dim) / (1 + (distance / Math.max(light.bright, 1)) ** 4);
  const halo = HALO.gain * Math.exp(-(distance ** 2) / (2 * Math.max(Math.max(light.bright, dim * 0.25) * HALO.size, 1) ** 2));
  const from = Math.min(light.bright, dim * (1 - LIGHT_FADE_MIN));
  return light.intensity * (level + halo) * fadeOf((dim - distance) / Math.max(dim - from, 1e-3)) * (light.surface ? 1 : beamShare(light, dx, dy, distance, texel));
}
