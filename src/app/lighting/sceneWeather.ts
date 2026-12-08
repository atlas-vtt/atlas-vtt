import { isRecord } from '../utils/guards';

/** The kinds of weather a scene may have. Scene files name them: an id here is never renamed or removed. */
export const WEATHER_KINDS = ['snow', 'rain', 'embers', 'sand', 'clouds', 'mist'] as const;

export type WeatherKind = (typeof WEATHER_KINDS)[number];

/**
 * The weather over a scene, the whole scene on every level, as its lighting options are. Saved in
 * the scene's file and never an undo step; an Atlas that does not know it leaves it unread.
 */
export interface SceneWeather {
  kind: WeatherKind;
  /** Where the wind blows to, degrees clockwise from up the map, as a token turns: 0 to 360. */
  direction: number;
  /** How hard the wind blows: 0 still air, 1 a gale. */
  speed: number;
  /** How much of the weather there is: 0 none, 1 as much as it gets. */
  density: number;
}

/** What a scene that had no weather starts with, apart from its kind: a breeze towards the lower right, half as much as there can be. */
export const WEATHER_START: Omit<SceneWeather, 'kind'> = { direction: 135, speed: 0.3, density: 0.5 };

export function isWeatherKind(value: unknown): value is WeatherKind {
  return WEATHER_KINDS.some((kind) => kind === value);
}

const unit = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback);

const degrees = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? ((value % 360) + 360) % 360 : fallback);

/**
 * A scene's weather as its file holds it, or null for none: a value that is no weather (missing,
 * not an object, a kind this Atlas does not know) is none. A number that is not one takes the
 * start's, and one out of its range is brought into it.
 */
export function readSceneWeather(saved: unknown): SceneWeather | null {
  if (!isRecord(saved) || !isWeatherKind(saved.kind)) return null;
  return {
    kind: saved.kind,
    direction: degrees(saved.direction, WEATHER_START.direction),
    speed: unit(saved.speed, WEATHER_START.speed),
    density: unit(saved.density, WEATHER_START.density),
  };
}
