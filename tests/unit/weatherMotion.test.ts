import { describe, expect, it } from 'vitest';
import { weatherVelocities, windVector } from '../../src/app/pixi/weather/weatherMotion';

interface Vector { x: number; y: number }

/** The four layer drifts of a kind in a wind blowing to `direction`. */
function drifts(kind: 'snow' | 'embers' | 'rain', direction: number, speed = 0.5): Vector[] {
  const velocities = weatherVelocities({ kind, direction, speed, density: 0.5 });
  return [0, 1, 2, 3].map((index) => ({ x: velocities[index * 2]!, y: velocities[index * 2 + 1]! }));
}

/** Degrees a drift heads off the wind, clockwise positive. */
function offWind(drift: Vector, direction: number): number {
  const wind = windVector(direction);
  return (Math.atan2(wind.x * drift.y - wind.y * drift.x, wind.x * drift.x + wind.y * drift.y) * 180) / Math.PI;
}

describe('what the wind moves each kind of weather at', () => {
  it.each(['snow', 'embers'] as const)('carries the layers of %s each its own way, all of them downwind', (kind) => {
    for (const direction of [0, 135, 290]) {
      const ways = drifts(kind, direction).map((drift) => offWind(drift, direction));
      // No two layers head the same way, so their paths cross and none slides beside another.
      for (const [index, way] of ways.entries()) {
        for (const other of ways.slice(index + 1)) expect(Math.abs(way - other)).toBeGreaterThan(2);
      }
      for (const way of ways) expect(Math.abs(way)).toBeLessThan(20);
      const paces = drifts(kind, direction).map((drift) => Math.hypot(drift.x, drift.y));
      expect(Math.max(...paces) / Math.min(...paces)).toBeGreaterThan(1.4);
    }
  });

  it('lets rain fall straight along the wind in every layer', () => {
    for (const way of drifts('rain', 200).map((drift) => offWind(drift, 200))) expect(Math.abs(way)).toBeLessThan(1e-6);
  });

  it('moves snow and embers faster the harder the wind blows', () => {
    for (const kind of ['snow', 'embers'] as const) {
      const calm = drifts(kind, 90, 0).map((drift) => Math.hypot(drift.x, drift.y));
      const gale = drifts(kind, 90, 1).map((drift) => Math.hypot(drift.x, drift.y));
      for (const [index, pace] of calm.entries()) {
        expect(pace).toBeGreaterThan(0);
        expect(gale[index]!).toBeGreaterThan(pace * 5);
      }
    }
  });
});
