import { describe, expect, it } from 'vitest';
import { groundLights } from '../../../../src/app/online/gm/book/litGround.ts';
import { mayShowAt, veilOf, type VeiledScene } from '../../../../src/app/online/gm/book/worldMapVeil.ts';
import { fogCoverage } from '../../../../src/app/fog/fogCoverage';

const TORCH = { bright: 10, dim: 20, color: '#ffc27a', intensity: 1, animation: 'none' };
/** A dark scene without tokens: a torch at (500, 500), a wall right of it, and a torch the GM switched off. */
const scene = (more: Record<string, unknown> = {}): VeiledScene => ({
  levels: undefined,
  state: {
    grid: { type: 'square', size: 50 }, lighting: { enabled: true, ambient: 0 },
    objects: {
      tokens: {}, walls: { w: { id: 'w', kind: 'wall', type: 'wall', p1: { x: 600, y: 0 }, p2: { x: 600, y: 1000 } } },
      lights: { on: { id: 'on', kind: 'light', x: 500, y: 500, emission: TORCH }, off: { id: 'off', kind: 'light', x: 100, y: 100, hidden: true, emission: TORCH } }, ...more,
    },
  },
});

describe('the lights of a map of the book players see all of', () => {
  it('are those that shine, in the scene\'s units and as far as walls let them, and pins show in them as at the table', () => {
    const lights = groundLights(scene(), null, { unitDistance: 5 });
    expect(lights).toHaveLength(1);
    // Twenty feet are four cells of 50 pixels.
    expect(lights[0]?.reach).toMatchObject({ bright: 100, dim: 200 });
    expect(Math.max(...lights[0]!.reach.polygon.map((point) => point.x))).toBeLessThan(601);
    const veil = veilOf(scene(), null, { fog: [], covered: fogCoverage({}) }, {}, 'all', lights);
    expect([400, 580, 650, 100].map((x) => mayShowAt(veil, { x, y: 500 }))).toEqual([true, true, false, false]);
  });

  it('light nothing past two hundred of them, which the book does not draw', () => {
    const torches = (count: number): VeiledScene => scene({ lights: Object.fromEntries(Array.from({ length: count }, (_, index) => [`t${index}`, { id: `t${index}`, kind: 'light', x: 100 + index, y: 500, emission: TORCH }])) });
    expect(groundLights(torches(200), null, { unitDistance: 5 })).toHaveLength(200);
    expect(groundLights(torches(201), null, { unitDistance: 5 })).toEqual([]);
  });

  it('reach as far as the map\'s own rules measure', () => {
    expect(groundLights(scene(), null, { unitDistance: 10 })[0]?.reach.dim).toBe(100);
  });
});
