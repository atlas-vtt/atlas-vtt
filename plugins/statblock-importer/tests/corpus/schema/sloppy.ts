import type { BoxPart } from '../../../src/textReader/teach/boxes/boxTypes';

/** Frames as a hand draws them: the reviewer's simultaneous stresses, each side a share of the part's own size. */

interface Frame { readonly parts: readonly BoxPart[] }

/** Shift right and down, and growth, in shares of the part's size. */
const STRESSES: Readonly<Record<string, readonly [x: number, y: number, grow: number]>> = {
  grow: [0, 0, 1], shrink: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], down: [0, 1, 0], up: [0, -1, 0], diagonal: [1, 1, 0],
};

function moved(frames: readonly Frame[], sides: (width: number, height: number) => readonly [number, number, number, number]): Frame[] {
  return frames.map(({ parts }) => ({ parts: parts.map(({ page, rect: [x0, y0, x1, y1] }) => {
    const [left, top, right, bottom] = sides(x1 - x0, y1 - y0);
    return { page, rect: [x0 + left, y0 + top, x1 + right, y1 + bottom] };
  }) }));
}

/** A number that comes out the same in every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function sloppyFrames(frames: readonly Frame[]): Record<string, Frame[]> {
  const out: Record<string, Frame[]> = {};
  for (const share of [0.05, 0.1]) {
    for (const [name, [x, y, grow]] of Object.entries(STRESSES)) {
      out[`${name}${share * 100}`] = moved(frames, (width, height) => [share * width * (x - grow / 2), share * height * (y - grow / 2), share * width * (x + grow / 2), share * height * (y + grow / 2)]);
    }
    const random = seeded(20261229);
    const edge = (size: number): number => (random() * 2 - 1) * share * size;
    out[`edges${share * 100}`] = moved(frames, (width, height) => [edge(width), edge(height), edge(width), edge(height)]);
  }
  return out;
}
