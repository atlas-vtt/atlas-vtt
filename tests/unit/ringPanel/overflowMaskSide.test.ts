import { expect, it } from 'vitest';
import { overflowMask } from '../../../src/app/pixi/token-renderer/look/overflowMask';

const frame = { x: -100, y: -100, width: 200, height: 200 };
const sideFor = (...radii: number[]): number | undefined => overflowMask({ arc: { at: 0, width: 180, erasures: radii.map((radius) => [radius, 0, 0]) }, none: 80, full: 90 }, frame).resolution;

it('draws the mask of a trimmed arc finer only where a stroke is too fine for it', () => {
  expect([sideFor(), sideFor(500, 200), sideFor(500, 12)]).toEqual([512, 512, 1024]);
});
