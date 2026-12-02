import type { SceneWeather, WeatherKind } from '../../lighting/sceneWeather';
import type { DriftVelocities } from '../utils/mapMotion';

interface Vector { x: number; y: number }

/** Where a wind of `direction` degrees blows to, in the map's frame (y down): 0 up the map, 90 to the right. */
export function windVector(direction: number): Vector {
  const angle = (direction * Math.PI) / 180;
  return { x: Math.sin(angle), y: -Math.cos(angle) };
}

const turned = ({ x, y }: Vector, degrees: number): Vector => {
  const angle = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
};

/** The drift of falling things, in the cells of their own layer a second: as fast in still air (`calm`) and in a gale (`gale`). */
function layered(wind: Vector, speed: number, calm: number, gale: number, classes: readonly number[]): number[] {
  const pace = calm + (gale - calm) * speed;
  return classes.flatMap((share) => [wind.x * pace * share, wind.y * pace * share]);
}

/** What each layer class moves at, against the first: no two classes keep step. */
const CLASSES = [1, 0.88, 1.12, 0.95];

/** A layer class of what the air carries about: its pace against the first, and how far off the wind it heads, in degrees. */
interface Strayed { share: number; off: number }

/** As `layered`, each class heading a little off the wind, so the layers cross one another. */
function strayed(wind: Vector, speed: number, calm: number, gale: number, classes: readonly Strayed[]): number[] {
  const pace = calm + (gale - calm) * speed;
  return classes.flatMap(({ share, off }) => {
    const way = turned(wind, off);
    return [way.x * pace * share, way.y * pace * share];
  });
}

const SNOW_CLASSES: readonly Strayed[] = [{ share: 1, off: 0 }, { share: 0.78, off: -9 }, { share: 1.24, off: 7 }, { share: 0.9, off: -4 }];
const EMBER_CLASSES: readonly Strayed[] = [{ share: 1, off: 0 }, { share: 0.7, off: 15 }, { share: 1.35, off: -11 }, { share: 0.85, off: 6 }];

/**
 * The four drifts each kind's shader reads (`uDriftA.xy`, `.zw`, `uDriftB.xy`, `.zw`), each a pair
 * in the units the shader moves it in, a second: a layer's own cells for falling things, the
 * pattern's units for clouds and mist (16 cells a cloud, 5 and 12 cells for the banks of mist, 8
 * for the field that rolls them). Each follows the wind; the harder it blows, the faster.
 */
const VELOCITIES: Readonly<Record<WeatherKind, (wind: Vector, speed: number) => number[]>> = {
  snow: (wind, speed) => strayed(wind, speed, 0.12, 2.2, SNOW_CLASSES),
  rain: (wind, speed) => layered(wind, speed, 2.5, 10, CLASSES),
  embers: (wind, speed) => strayed(wind, speed, 0.15, 1.6, EMBER_CLASSES),
  sand: (wind, speed) => {
    const pace = 0.04 + 0.5 * speed;
    const roll = turned(wind, 35);
    return [...layered(wind, speed, 1.5, 11, CLASSES.slice(0, 2)), wind.x * pace, wind.y * pace, roll.x * pace * 0.4, roll.y * pace * 0.4];
  },
  clouds: (wind, speed) => {
    const pace = (0.12 + 2.4 * speed) / 16;
    const fold = turned(wind, -25);
    return [wind.x * pace, wind.y * pace, fold.x * pace * 0.45, fold.y * pace * 0.45, 0, 0, 0, 0];
  },
  mist: (wind, speed) => {
    const pace = 0.05 + 0.7 * speed;
    const second = turned(wind, 20);
    const roll = turned(wind, -40);
    return [wind.x * pace / 5, wind.y * pace / 5, second.x * pace * 0.7 / 12, second.y * pace * 0.7 / 12, roll.x * pace * 0.3 / 8, roll.y * pace * 0.3 / 8, 0, 0];
  },
};

/** The drift velocities of `weather`, for its `DriftTrack`. */
export function weatherVelocities({ kind, direction, speed }: SceneWeather): DriftVelocities {
  return VELOCITIES[kind](windVector(direction), speed);
}
