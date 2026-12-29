import { describe, expect, it } from 'vitest';
import { SHADE_WIDTHS, shadeMaps } from '../../../src/app/pixi/token-renderer/look/depth/shadeMaps';
import { thrownBy } from '../../../src/app/pixi/token-renderer/look/depth/thrownShadows';
import type { Lamp, TokenLight } from '../../../src/app/pixi/token-renderer/look/depth/lamps';

describe('a picture\'s shade maps', () => {
  const SIDE = 208;
  const ACROSS = 130;
  const drawn = (at: (x: number, y: number) => boolean): Uint8Array => Uint8Array.from({ length: SIDE * SIDE * 4 }, (_, i) => (i % 4 === 3 && at((i >> 2) % SIDE, Math.floor((i >> 2) / SIDE)) ? 255 : 0));

  it('are Gaussian blurs of its outline, each the next width', () => {
    const maps = shadeMaps(drawn((x) => x >= SIDE / 2), SIDE, ACROSS);
    for (let level = 0; level < 4; level++) {
      const sigma = SHADE_WIDTHS.least * SHADE_WIDTHS.step ** level * ACROSS;
      const at = (away: number): number => maps[(100 * SIDE + SIDE / 2 + away) * 4 + level]! / 255;
      // An edge blurred by a Gaussian is half covered at the edge, and by 16 and 84 % one width to either side.
      expect((at(0) + at(-1)) / 2).toBeCloseTo(0.5, 1);
      const [low, high] = [Math.floor(sigma), Math.ceil(sigma)];
      expect(at(low)).toBeLessThan(0.9);
      expect(at(high)).toBeGreaterThan(0.79);
    }
  });

  it('keep a thin line\'s whole shade however wide it is spread, and show no box in it', () => {
    const maps = shadeMaps(drawn((x) => x === 100 || x === 101), SIDE, ACROSS);
    for (let level = 0; level < 3; level++) {
      const row = Array.from({ length: SIDE }, (_, x) => maps[(104 * SIDE + x) * 4 + level]!);
      expect(row.reduce((sum, value) => sum + value, 0) / 510).toBeCloseTo(1, 0.8);
      const top = row.indexOf(Math.max(...row));
      for (let x = top + 1; x < SIDE; x++) expect(row[x]!).toBeLessThanOrEqual(row[x - 1]!);
    }
  });
});

describe('the shadows a token throws', () => {
  const lamp = (x: number, y: number, share: number): Lamp => ({ key: `${x}`, x, y, share, colour: [1, 0.6, 0.2] });
  const thrown = (level: 'fine' | 'medium' | 'coarse', ...lamps: Lamp[]): ReturnType<typeof thrownBy> => {
    const light: TokenLight = { sun: lamps.reduce((rest, { share }) => rest - share, 1), lamps };
    return thrownBy(light, lamps.map(({ x, y }) => [x, y, 2] as const), level);
  };

  it('are one for each light, or one for all, nearly as dark as they are together where they fall one way', () => {
    const lamps = [lamp(-3, 0, 0.5), lamp(0, 3, 0.3)];
    const own = thrown('fine', ...lamps);
    expect(own).toHaveLength(3);
    for (const level of ['medium', 'coarse'] as const) {
      const [one, ...more] = thrown(level, ...lamps);
      expect(more).toHaveLength(0);
      const all = own.reduce((sum, { takes }) => sum + takes[0], 0);
      expect(one!.takes[0]).toBeLessThanOrEqual(all);
      expect(one!.takes[0]).toBeGreaterThan(0.8 * all);
      // It falls between the two, nearer to the stronger lamp's way.
      expect(one!.x).toBeLessThan(0);
      expect(Math.abs(one!.x)).toBeGreaterThan(Math.abs(one!.y));
    }
  });

  it('are less dark as one where the lights stand on opposite sides', () => {
    const dark = (x: number): number => thrown('medium', lamp(-3, 0, 0.5), lamp(x, 0, 0.5))[0]!.takes[0];
    expect(dark(3)).toBeLessThan(0.7 * dark(-3));
  });

  it('change little by little as a light is moved onto the token', () => {
    const at = (x: number): ReturnType<typeof thrown>[number] => thrown('fine', lamp(x, 0, 1))[0]!;
    // Where the shadow of something half a radius high and one out falls, and how dark it is.
    const falls = ({ x, height }: ReturnType<typeof at>): number => 1 + ((1 - x) * 0.5) / (height - 0.5);
    for (let x = 0; x < 3; x += 0.05) {
      expect(Math.abs(falls(at(x + 0.05)) - falls(at(x)))).toBeLessThan(0.02);
      expect(Math.abs(at(x + 0.05).takes[0] - at(x).takes[0])).toBeLessThan(0.03);
    }
    // On it, it counts as held aside: as dark as any other, and falling one way over the whole token, as daylight does.
    const held = at(0);
    expect(held.takes[0]).toBeCloseTo(at(2).takes[0]);
    expect(held.x / held.height).toBeLessThan(-0.15);
    expect(held.y / held.height).toBeLessThan(-0.2);
    expect(held.height).toBeGreaterThan(20);
  });

  it('move without a jump as one light comes in over another', () => {
    const way = (share: number): number => { const [one] = thrown('medium', lamp(-3, 0, share), lamp(3, 0, 1 - share)); return one!.x / one!.height; };
    for (let share = 0; share < 1; share += 0.02) expect(Math.abs(way(share + 0.02) - way(share))).toBeLessThan(0.06);
    // A lamp alone, and with the first trace of another: the same shadow all over the token, so from as far away.
    const [alone] = thrown('medium', lamp(-3, 0, 1));
    const [own] = thrown('fine', lamp(-3, 0, 1));
    for (const key of ['x', 'y', 'height'] as const) expect(alone![key]).toBeCloseTo(own![key], 6);
    const [joined] = thrown('medium', lamp(-3, 0, 0.9999), lamp(3, 0, 0.0001));
    for (const key of ['x', 'y', 'height'] as const) expect(joined![key]).toBeCloseTo(alone![key], 1);
  });
});
