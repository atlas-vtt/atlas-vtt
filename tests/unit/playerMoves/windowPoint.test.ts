import { expect, it } from 'vitest';
import { fromPictureCentre, toWorld } from '../../../src/app/playerMoves/windowPoint';

const WINDOW = { width: 1000, height: 600 };
/** Where CSS puts a point of the turned picture, given from its middle: `rotate()` turns clockwise. */
const drawnAt = (x: number, y: number, degrees: number): { x: number; y: number } => {
  const angle = (degrees * Math.PI) / 180;
  return { x: 500 + x * Math.cos(angle) - y * Math.sin(angle), y: 300 + x * Math.sin(angle) + y * Math.cos(angle) };
};

it.each([0, 90, 180, 270] as const)('finds the point of the picture under a finger on a TV turned by %i degrees', (rotation) => {
  const at = fromPictureCentre(drawnAt(120, -40, rotation), WINDOW, rotation);
  expect(at.x).toBeCloseTo(120);
  expect(at.y).toBeCloseTo(-40);
});

it('reads that point on the map through the picture\'s camera', () => {
  expect(toWorld({ x: 120, y: -40 }, { centerX: 1000, centerY: 700, scale: 2 })).toEqual({ x: 1060, y: 680 });
});
