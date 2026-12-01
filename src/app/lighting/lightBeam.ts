import type { LightEmission } from '../types/lightingTypes';
import { fadeOf } from './lightingConstants';
import type { Point } from '../types/visionTypes';
import { coneAngle, visionCone, type VisionCone } from '../vision/visionCone';

/** The beam slider: from a narrow beam to all around, in degrees. */
export const BEAM_SLIDER = { min: 15, max: 360, step: 5 } as const;
/** The inner angle's slider: from a beam that fades from its axis on, up to the beam's own width. */
export const INNER_SLIDER = { min: 0, step: 5 } as const;
/** Degrees a light turns by: on its slider, and when its handle is dragged (whole degrees with Alt). */
export const DIRECTION_STEP = 5;

/** A light on the map: a placed one with its own rotation, or a carried one with its token's. */
interface Shining {
  rotation?: number;
  emission: LightEmission;
  /** An area light glows from its whole area (`LightSource.area`). */
  area?: readonly Point[] | undefined;
}

/**
 * The cone a light shines in, or none when it shines all around. A source of magical darkness
 * never has one: it fills its radius; nor has an area light, which glows from its whole area.
 * `apex` is the radius lit all around at the light itself.
 */
export function beamOf(light: Shining, apex = 0): VisionCone | undefined {
  return light.emission.darkness || light.area ? undefined : visionCone(light.rotation, light.emission.angle, apex);
}

/** The emission shining `degrees` wide. A full turn stores no angle: the light shines all around. */
export function withBeam(emission: LightEmission, degrees: number): LightEmission {
  const angle = coneAngle(degrees);
  if (angle === coneAngle(emission.angle)) return emission;
  const { angle: _angle, ...rest } = emission;
  return angle === undefined ? rest : { ...rest, angle };
}

/**
 * The width in degrees of a beam's full brightness (`LightEmission.innerAngle`, a preset's or a
 * stored light's, unchecked): at least 0, below the beam's angle. Undefined for a light without a
 * beam, and for one at full brightness out to its sides: no inner angle, or one as wide as the beam.
 */
export function beamInner(beam: { angle?: unknown; innerAngle?: unknown }): number | undefined {
  const angle = coneAngle(beam.angle);
  const inner = beam.innerAngle;
  if (angle === undefined || typeof inner !== 'number' || !Number.isFinite(inner) || inner >= angle) return undefined;
  return Math.max(0, inner);
}

/** The emission with a beam at full brightness `degrees` wide; as wide as the beam or wider stores none. */
export function withInner(emission: LightEmission, degrees: number): LightEmission {
  const { innerAngle: _inner, ...rest } = emission;
  const inner = beamInner({ ...rest, innerAngle: degrees });
  if (inner === emission.innerAngle) return emission;
  return inner === undefined ? rest : { ...rest, innerAngle: inner };
}

/**
 * The share of a beam's light its inner angle leaves at `offAxis` radians from where it faces:
 * 1 within `inner` (half the inner angle), fading (`fadeOf`) to 0 at `half`, the beam's side.
 * The light map takes the lower of this and the soft edge (`inCone` in `lightMapShader.ts`, which
 * this mirrors), so the edge stays the narrowest the fade can be.
 */
export function innerShare(offAxis: number, half: number, inner: number): number {
  return inner >= half ? 1 : fadeOf((half - offAxis) / (half - inner));
}

/** The rotation (degrees: 0 faces up, turning clockwise, as a token's) of a light at `origin` that faces `point`. */
export function directionTo(origin: Point, point: Point): number {
  return ((Math.atan2(point.y - origin.y, point.x - origin.x) * 180) / Math.PI + 450) % 360;
}

/** A dragged direction: in steps of five degrees, or whole degrees with `free` (Alt held), within one turn. */
export function snapDirection(degrees: number, free: boolean): number {
  const step = free ? 1 : DIRECTION_STEP;
  return (((Math.round(degrees / step) * step) % 360) + 360) % 360;
}
