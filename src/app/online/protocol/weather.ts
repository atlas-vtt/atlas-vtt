import { isRecord } from './shape.ts';

/** The kinds of weather a scene may show, as Atlas stores them: an id here is never renamed or removed. */
export const SHARED_WEATHER_KINDS = ['snow', 'rain', 'embers', 'sand', 'clouds', 'mist'] as const;
export type SharedWeatherKind = (typeof SHARED_WEATHER_KINDS)[number];

/**
 * The weather over a whole scene, as the GM's map shows it: `direction` where the wind blows to, in
 * degrees clockwise from up the map; `speed` and `density` from 0 to 1. Nothing else of the scene.
 */
export interface SharedWeather {
  readonly kind: SharedWeatherKind;
  readonly direction: number;
  readonly speed: number;
  readonly density: number;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isKind = (value: unknown): value is SharedWeatherKind => SHARED_WEATHER_KINDS.some((kind) => kind === value);

/**
 * The weather a message names, its numbers brought into range, or null for none: a kind this page
 * does not know, or a number that is none, reads as no weather, never as an error.
 */
export function parseWeather(value: unknown): SharedWeather | null {
  if (!isRecord(value) || !isKind(value.kind) || !finite(value.direction) || !finite(value.speed) || !finite(value.density)) return null;
  const unit = (part: number): number => Math.min(1, Math.max(0, part));
  return { kind: value.kind, direction: ((value.direction % 360) + 360) % 360, speed: unit(value.speed), density: unit(value.density) };
}
