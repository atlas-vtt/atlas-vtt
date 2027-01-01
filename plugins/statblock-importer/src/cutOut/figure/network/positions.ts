import type { FigureModel } from './figureModel';
import { GRID, INPUT_SIZE } from './imageEncoder';

/** The length of the vectors the mask half of the network speaks in. */
export const VECTOR = 256;

/** A place of the network's picture (0 to `INPUT_SIZE`) as a vector of sines and cosines, of which near places share most. */
export type PlaceInWaves = (x: number, y: number, into: Float32Array, at: number) => void;

export function placeInWaves(model: FigureModel): PlaceInWaves {
  // Two rows: how fast each wave runs along x and along y.
  const waves = model.vector('positions');
  const half = VECTOR / 2;
  return (x, y, into, at) => {
    const across = (2 * x) / INPUT_SIZE - 1;
    const down = (2 * y) / INPUT_SIZE - 1;
    for (let i = 0; i < half; i++) {
      const angle = 2 * Math.PI * (across * (waves[i] ?? 0) + down * (waves[half + i] ?? 0));
      into[at + i] = Math.sin(angle);
      into[at + half + i] = Math.cos(angle);
    }
  };
}

/** The places of the grid's pixels, each seen at its middle. */
export function gridPositions(place: PlaceInWaves): Float32Array {
  const pixel = INPUT_SIZE / GRID;
  const all = new Float32Array(GRID * GRID * VECTOR);
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) place((x + 0.5) * pixel, (y + 0.5) * pixel, all, (y * GRID + x) * VECTOR);
  return all;
}
