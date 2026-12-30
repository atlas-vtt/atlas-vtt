import { describe, expect, it } from 'vitest';
import type { Mask } from '../../../src/cutOut/cutOut';
import { compact, resized, spread } from '../../../src/cutOut/work/compactMask';

const mask = (width: number, height: number, value: (x: number, y: number) => number): Mask => ({ width, height, data: Uint8Array.from({ length: width * height }, (_, at) => value(at % width, Math.floor(at / width))) });

describe('a mask kept small', () => {
  it('comes back as it was, also after runs longer than one number holds', () => {
    for (const each of [mask(700, 3, (x) => (x < 600 ? 0 : x)), mask(5, 5, (x, y) => (x * y * 13) % 256), mask(300, 1, () => 255)]) expect(spread(compact(each))).toEqual(each);
    expect(compact(mask(1000, 1000, (x, y) => (Math.hypot(x - 500, y - 500) < 300 ? 255 : 0))).runs.length).toBeLessThan(20_000);
  });

  it('keeps its shape and place at another size', () => {
    const small = mask(100, 80, (x, y) => (x >= 20 && x < 60 && y >= 10 && y < 50 ? 255 : 0));
    const large = resized(small, 200, 160);
    const at = (x: number, y: number): number => large.data[y * 200 + x]!;
    expect([at(80, 60), at(42, 60), at(37, 60), at(80, 97), at(80, 103), at(199, 159)]).toEqual([255, 255, 0, 255, 0, 0]);
    expect(large.data.filter((value) => value > 127)).toHaveLength(80 * 80);
    expect(resized(mask(1, 1, () => 200), 3, 2).data).toEqual(new Uint8Array(6).fill(200));
  });
});
