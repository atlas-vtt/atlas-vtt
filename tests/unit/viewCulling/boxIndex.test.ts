import { describe, expect, it } from 'vitest';
import { BoxIndex } from '../../../src/app/pixi/viewCulling/boxIndex';
import type { Box } from '../../../src/app/vision/polygonBounds';
import { random } from '../../helpers/hashCorpus';

const box = (minX: number, minY: number, maxX: number, maxY: number): Box => ({ minX, minY, maxX, maxY });
const meets = (a: Box, b: Box): boolean => a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
const sorted = (keys: Iterable<number>): number[] => [...keys].sort((a, b) => a - b);

type Layout = (rand: () => number) => Box;

/** Boxes as a map holds them: tokens of a few cells, a crowd on one spot, giant ones, ones left and above of zero, far out ones. */
const LAYOUTS: Record<string, Layout> = {
  tokens: (rand) => {
    const [x, y, side] = [rand() * 8000, rand() * 8000, 40 + rand() * 200];
    return box(x - side / 2, y - side / 2, x + side / 2, y + side / 2);
  },
  crowd: (rand) => {
    const [x, y] = [500 + rand() * 30, 500 + rand() * 30];
    return box(x - 35, y - 35, x + 35, y + 35);
  },
  giants: (rand) => {
    const [x, y, side] = [rand() * 8000, rand() * 8000, rand() < 0.2 ? 3000 + rand() * 5000 : 70];
    return box(x - side / 2, y - side / 2, x + side / 2, y + side / 2);
  },
  aroundZero: (rand) => {
    const [x, y] = [(rand() - 0.5) * 900, (rand() - 0.5) * 900];
    return box(x - 20, y - 20, x + 20, y + 20);
  },
  points: (rand) => {
    const [x, y] = [rand() * 4000, rand() * 4000];
    return box(x, y, x, y);
  },
  farOut: (rand) => {
    const [x, y] = rand() < 0.1 ? [1e12 * rand(), -1e12 * rand()] : [rand() * 4000, rand() * 4000];
    return box(x - 30, y - 30, x + 30, y + 30);
  },
};

/** Every box filed, as a loop over all of them answers. */
class Brute {
  readonly boxes = new Map<number, Box>();
  touching(query: Box): number[] {
    return sorted([...this.boxes].filter(([, own]) => meets(own, query)).map(([key]) => key));
  }
  at(x: number, y: number): number[] {
    return this.touching(box(x, y, x, y));
  }
}

/** A query near a filed box, where the answer matters, or anywhere, of any size from a point to a whole map. */
function query(rand: () => number, near: Box | undefined): Box {
  const [cx, cy] = near && rand() < 0.6 ? [(near.minX + near.maxX) / 2 + (rand() - 0.5) * 300, (near.minY + near.maxY) / 2 + (rand() - 0.5) * 300] : [rand() * 9000 - 500, rand() * 9000 - 500];
  const half = [0, 5, 60, 400, 3000][Math.floor(rand() * 5)]!;
  return box(cx - half, cy - half * (0.5 + rand()), cx + half, cy + half);
}

describe('boxes filed by the cells of a grid', () => {
  it.each(Object.keys(LAYOUTS))('answers as a loop over every box does while boxes come, move and go: %s', (name) => {
    const rand = random(17);
    const layout = LAYOUTS[name]!;
    for (const cell of [64, 256, 1000]) {
      const index = new BoxIndex<number>(cell);
      const brute = new Brute();
      for (let step = 0; step < 1500; step++) {
        const key = Math.floor(rand() * 200);
        const roll = rand();
        if (roll < 0.15) {
          expect(index.delete(key)).toBe(brute.boxes.delete(key));
        } else if (roll < 0.45 && brute.boxes.has(key)) {
          // A move: a step a drag makes, or a jump across the map.
          const was = brute.boxes.get(key)!;
          const [dx, dy] = rand() < 0.7 ? [(rand() - 0.5) * 20, (rand() - 0.5) * 20] : [(rand() - 0.5) * 4000, (rand() - 0.5) * 4000];
          const moved = box(was.minX + dx, was.minY + dy, was.maxX + dx, was.maxY + dy);
          index.set(key, moved);
          brute.boxes.set(key, moved);
        } else {
          const placed = layout(rand);
          index.set(key, placed);
          brute.boxes.set(key, placed);
        }
        expect(index.size).toBe(brute.boxes.size);
        const near = brute.boxes.get(Math.floor(rand() * 200));
        const asked = query(rand, near);
        expect(sorted(index.touching(asked))).toEqual(brute.touching(asked));
        const [x, y] = near && rand() < 0.7 ? [near.minX + (near.maxX - near.minX) * rand(), near.minY + (near.maxY - near.minY) * rand()] : [rand() * 8000, rand() * 8000];
        expect(sorted(index.at({ x, y }))).toEqual(brute.at(x, y));
      }
    }
  });

  it('finds a box by its edges and corners, and nothing a hair beside them', () => {
    const index = new BoxIndex<string>(100);
    index.set('a', box(100, 100, 200, 200));
    expect(index.touching(box(200, 200, 300, 300))).toEqual(['a']);
    expect(index.touching(box(200.0001, 0, 300, 300))).toEqual([]);
    expect(index.at({ x: 100, y: 200 })).toEqual(['a']);
    expect(index.at({ x: 99.999, y: 150 })).toEqual([]);
  });

  it('answers a box filed in many cells once', () => {
    const index = new BoxIndex<string>(10);
    index.set('wide', box(0, 0, 75, 75));
    expect(index.touching(box(-5, -5, 80, 80))).toEqual(['wide']);
  });

  it('keeps a box whose numbers are not finite, and finds it by no question', () => {
    const index = new BoxIndex<string>(50);
    index.set('broken', box(Number.NaN, 0, 10, 10));
    index.set('fine', box(0, 0, 10, 10));
    expect(index.has('broken')).toBe(true);
    expect(index.touching(box(-1e9, -1e9, 1e9, 1e9))).toEqual(['fine']);
    expect(index.at({ x: 5, y: 5 })).toEqual(['fine']);
    index.set('broken', box(0, 0, 10, 10));
    expect(index.touching(box(0, 0, 1, 1)).sort()).toEqual(['broken', 'fine']);
  });

  it('answers nothing for a question whose numbers are not finite', () => {
    const index = new BoxIndex<string>(50);
    index.set('a', box(0, 0, 10, 10));
    expect(index.touching(box(0, 0, Number.POSITIVE_INFINITY, 10))).toEqual([]);
    expect(index.at({ x: Number.NaN, y: 0 })).toEqual([]);
  });

  it('copies the box it is given, so a box changed afterwards moves nothing', () => {
    const index = new BoxIndex<string>(50);
    const given = box(0, 0, 10, 10);
    index.set('a', given);
    given.minX = 500;
    given.maxX = 510;
    expect(index.at({ x: 5, y: 5 })).toEqual(['a']);
    expect(index.at({ x: 505, y: 5 })).toEqual([]);
  });

  it('forgets every box at once', () => {
    const index = new BoxIndex<number>(50);
    for (let key = 0; key < 20; key++) index.set(key, box(key * 30, 0, key * 30 + 20, 20));
    index.clear();
    expect(index.size).toBe(0);
    expect(index.touching(box(-1e6, -1e6, 1e6, 1e6))).toEqual([]);
  });

  it('refuses a cell that is no length', () => {
    expect(() => new BoxIndex<string>(0)).toThrow(RangeError);
    expect(() => new BoxIndex<string>(Number.NaN)).toThrow(RangeError);
  });
});
