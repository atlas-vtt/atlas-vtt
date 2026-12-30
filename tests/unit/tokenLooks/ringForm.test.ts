import { describe, expect, it } from 'vitest';
import { ringForm } from '../../../src/app/pixi/token-renderer/look/depth/ringForm';
import { seededRandom } from '../../helpers/randomFog';

const SIDE = 200;
const HALF = SIDE / 2;
const INNER = 0.7;
const OUTER = 1;

/** A round ring that fills its picture, as light at each place as `tone` says of the angle and of how far across its band (0 at the opening, 1 at the rim) it lies. */
function ring(tone: (angle: number, across: number) => number, alpha: (across: number) => number = () => 1): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let i = 0; i < SIDE * SIDE; i++) {
    const [x, y] = [((i % SIDE) + 0.5) / HALF - 1, (Math.floor(i / SIDE) + 0.5) / HALF - 1];
    const r = Math.hypot(x, y);
    if (r < INNER || r > OUTER) continue;
    const across = (r - INNER) / (OUTER - INNER);
    const value = 255 * tone(Math.atan2(y, x), across);
    rgba.set([value, value, value, 255 * alpha(across)], i * 4);
  }
  return rgba;
}

interface Place { readonly out: number; readonly x: number; readonly y: number; readonly painted: number }

/** What the form of `rgba` says at `angle` (degrees, down is 90) and `r` of its half width: how far the place leans outward, its lean, and the light painted there by what a flat place has. */
function placeOf(form: Uint8Array): (angle: number, r: number) => Place {
  return (angle, r) => {
    const way = (angle * Math.PI) / 180;
    const i = Math.floor(HALF + Math.sin(way) * r * HALF) * SIDE + Math.floor(HALF + Math.cos(way) * r * HALF);
    const [x, y] = [form[i * 4]! / 127.5 - 1, form[i * 4 + 1]! / 127.5 - 1];
    return { out: x * Math.cos(way) + y * Math.sin(way), x, y, painted: 2 ** ((form[i * 4 + 2]! / 255) * 5 - 3) };
  };
}
const formOf = (rgba: Uint8ClampedArray, moves = false): ReturnType<typeof placeOf> => placeOf(ringForm(rgba, SIDE, SIDE, INNER * HALF, moves).cells);

/** Where a round body across the band faces, and how much light from `from` degrees it has there. */
const litFrom = (from: number) => (angle: number, across: number): number => {
  const lean = Math.sin((across - 0.5) * Math.PI) * 0.7;
  return 0.3 + 0.35 * (Math.sqrt(1 - lean * lean) + lean * 1.2 * Math.cos(angle - (from * Math.PI) / 180));
};

describe('the form read from a ring\'s picture', () => {
  it('is a round body: outward at the rim, inward at the opening, up between them, all round alike', () => {
    const at = formOf(ring(() => 0.6));
    for (let angle = 5; angle < 360; angle += 20) {
      expect(at(angle, 0.97).out, `rim at ${angle}`).toBeGreaterThan(0.45);
      expect(at(angle, 0.73).out, `opening at ${angle}`).toBeLessThan(-0.45);
      expect(Math.abs(at(angle, 0.85).out), `middle at ${angle}`).toBeLessThan(0.15);
    }
  });

  it('knows from where a ring was painted lit, whichever side that is, and that an even one was not', () => {
    for (const from of [225, 45, 0, 100]) {
      const at = formOf(ring(litFrom(from)));
      expect(at(from, 0.96).painted, `toward the light from ${from}`).toBeGreaterThan(1.2);
      expect(at(from + 180, 0.96).painted, `away from it, from ${from}`).toBeLessThan(0.8);
      // The inner wall across the ring faces it too.
      expect(at(from + 180, 0.74).painted, `the inner wall, from ${from}`).toBeGreaterThan(1.15);
    }
    const even = formOf(ring(() => 0.6));
    for (const angle of [10, 100, 190, 280]) expect(even(angle, 0.96).painted).toBeCloseTo(1, 1);
  });

  it('takes no ornament on one side for light, wherever on the band it lies', () => {
    const near = (angle: number): boolean => Math.abs(angle + Math.PI / 2) < Math.PI / 4;
    for (const [name, lies] of [['the rim', (a: number): boolean => a > 0.6], ['the opening', (a: number): boolean => a < 0.4], ['all of it', (): boolean => true]] as const) {
      const at = formOf(ring((angle, across) => (near(angle) && lies(across) ? 0.95 : 0.2)));
      for (const angle of [90, 180, 270, 0]) expect(Math.abs(at(angle, 0.96).painted - 1), `${name}, at ${angle}`).toBeLessThan(0.12);
    }
  });

  it('is as round of glass as of wood, and none of smoke that thins out', () => {
    const glass = formOf(ring(() => 0.6, () => 0.4));
    const smoke = formOf(ring(() => 0.6, (across) => Math.sin(across * Math.PI) ** 2));
    for (const angle of [20, 140, 260]) {
      expect(glass(angle, 0.97).out).toBeGreaterThan(0.45);
      expect(Math.abs(smoke(angle, 0.95).out)).toBeLessThan(0.2);
      expect(Math.abs(smoke(angle, 0.75).out)).toBeLessThan(0.2);
    }
  });

  it('keeps its form where glass is clearer on one side', () => {
    const rgba = ring(() => 0.6);
    for (let i = 0; i < SIDE * SIDE; i++) rgba[i * 4 + 3] = rgba[i * 4 + 3]! && 255 * (0.42 + (0.22 * (i % SIDE)) / SIDE);
    const at = formOf(rgba);
    for (const angle of [0, 90, 180, 270]) expect(at(angle, 0.97).out, `at ${angle}`).toBeGreaterThan(0.3);
  });

  it('takes no painted pattern and no grain for light', () => {
    const rand = seededRandom(3);
    const checks = formOf(ring((angle) => (Math.floor((angle / Math.PI) * 9) % 2 === 0 ? 0.9 : 0.3)));
    const grain = formOf(ring(() => 0.3 + 0.4 * rand()));
    for (const at of [checks, grain]) for (const angle of [15, 105, 195, 285]) expect(at(angle, 0.96).painted).toBeCloseTo(1, 1);
  });

  it('has the small forms of a still picture, dark places lying deep, and none of one that moves', () => {
    // A dark groove round the middle of the band: its walls face each other.
    const grooved = ring((_, across) => (Math.abs(across - 0.5) < 0.07 ? 0.15 : 0.7));
    const [still, moving] = [formOf(grooved), formOf(grooved, true)];
    const walls = (at: typeof still): number => at(30, 0.825).out - at(30, 0.875).out;
    expect(walls(still)).toBeGreaterThan(0.5);
    expect(walls(moving)).toBeLessThan(0.1);
  });

  it('is of any picture a form: one that is empty, whole, or a line wide', () => {
    for (const alpha of [0, 255]) {
      const form = ringForm(new Uint8ClampedArray(40 * 12 * 4).fill(alpha), 40, 12, 3).cells;
      expect(form).toHaveLength(40 * 12 * 4);
      // Up, where nothing says otherwise.
      expect(form[(6 * 40 + 20) * 4]).toBeGreaterThan(110);
      expect(form[(6 * 40 + 20) * 4]).toBeLessThan(146);
    }
    expect(ringForm(new Uint8ClampedArray(4 * 4 * 4).fill(255), 4, 4, 0).cells).toHaveLength(64);
  });
});
