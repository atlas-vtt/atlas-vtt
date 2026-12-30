import { describe, expect, it } from 'vitest';
import { ground } from '../../../src/cutOut/page/ground';
import { settleEdges } from '../../../src/cutOut/edges';
import { compositeOver, openKnown } from './drawing';

function render(pixel: (x: number, y: number) => readonly [number, number, number, number], votes: number) {
  const size = 120;
  const art = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) art.set(pixel(x, y), (y * size + x) * 4);
  }
  const { bare } = compositeOver(size, size, art, () => [255, 255, 255]);
  const { known } = ground(bare, bare, [0, 0, size, size], true);
  const likely = openKnown(size, size);
  likely.data.fill(votes);
  const cut = settleEdges(bare, likely, known, false);
  const at = (x: number, y: number) => Array.from(cut.rgba.slice(4 * (y * size + x), 4 * (y * size + x + 1)));
  return { at, known };
}

describe('from a placed illustration on paper to a cutout', () => {
  it('unmixes the transition pixels instead of carrying the paper into the token', () => {
    const { at, known } = render((x, y) => [42, 26, 16, y < 20 || y > 100 || x > 100 || x < 20 ? 0 : x === 20 ? 122 : 255], 255);
    expect(known.data[60 * 120 + 20]).toBe(128);
    expect(known.data[60 * 120 + 60]).toBe(255);
    const edge = at(20, 60);
    expect(Math.abs(edge[3]! - 122)).toBeLessThan(5);
    expect(Math.abs(edge[0]! - 42)).toBeLessThan(6);
    expect(at(21, 60)).toEqual([42, 26, 16, 255]);
  });

  it('preserves pale textured fabric behind a fine contour when likelihood misses it', () => {
    const { at } = render((x, y) => {
      const r = Math.max(Math.abs(x - 60), Math.abs(y - 60));
      if (r > 43) return [0, 0, 0, 0];
      if (r === 43) return [156, 142, 147, 255];
      return x < 50 ? [49, 80, 145, 255] : [246 - y % 5, 234 + x % 9, 248, 255];
    }, 0);
    for (let x = 50; x <= 102; x++) expect(at(x, 60)[3]).toBe(255);
  });

  it('clears a flat gap through hair, keeping the eye and the light in it', () => {
    const { at } = render((x, y) => {
      if (Math.max(Math.abs(x - 60), Math.abs(y - 60)) > 48) return [0, 0, 0, 0];
      if (Math.hypot(x - 60, y - 60) < 8 || Math.hypot(x - 24, y - 60) < 7 || Math.hypot(x - 24, y - 30) < 2) return [255, 255, 255, 255];
      return [114, 55, 30, 255];
    }, 250);
    expect(at(24, 60)[3]).toBe(0);
    expect(at(60, 60)[3]).toBe(255);
    expect(at(24, 30)[3]).toBe(255);
  });
});

it('keeps a fine stroke and fades a soft shadow into the paper', () => {
  const { at } = render((x, y) => {
    if (y === 40 && x >= 10 && x <= 60) return [20, 38, 65, 225];
    const r = Math.max(Math.abs(x - 60), Math.abs(y - 60));
    return [30, 52, 16, Math.min(255, Math.max(0, (42 - r) * 13))];
  }, 0);
  expect(at(12, 40)[3]).toBeGreaterThan(190);
  const ramp = Array.from({ length: 10 }, (_, i) => at(18 + i, 60)[3]!);
  expect(ramp[0]).toBe(0);
  expect(ramp[1]).toBeLessThan(30);
  for (let i = 1; i < ramp.length; i++) expect(ramp[i]).toBeGreaterThan(ramp[i - 1]!);
});

it('unmixes saturated colour on tinted paper without amplifying detached compression noise', () => {
  const size = 96;
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let y = 16; y < 80; y++) {
    for (let x = 16; x < 80; x++) rgba.set([0, 40, 35, x === 16 ? 128 : 255], (y * size + x) * 4);
  }
  const { bare } = compositeOver(size, size, rgba, (x, y) => [220, 200, x === 7 && y === 7 ? 168 : 180]);
  const { known } = ground(bare, bare, [0, 0, size, size], true);
  const cut = settleEdges(bare, openKnown(size, size), known, false);
  expect(cut.rgba[(7 * size + 7) * 4 + 3]).toBe(0);
  const pixel = (35 * size + 16) * 4;
  expect(cut.rgba[pixel]).toBeLessThan(4);
  expect(Math.abs(cut.rgba[pixel + 3]! - 128)).toBeLessThan(3);
});
