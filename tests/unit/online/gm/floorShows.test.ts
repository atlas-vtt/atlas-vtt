import { describe, expect, it } from 'vitest';
import { fogCoverage } from '../../../../src/app/fog/fogCoverage';
import { PLAIN_FOG_LOOK } from '../../../../src/app/fog/fogLook';
import { showsAnything } from '../../../../src/app/online/gm/book/floorShows.ts';
import type { GroundLight } from '../../../../src/app/online/gm/book/litGround.ts';
import type { PartlyCovered, WorldMapLight } from '../../../../src/app/online/gm/book/worldMapVeil.ts';
import type { FogOperation } from '../../../../src/app/types/fogTypes';

const IMAGE = { width: 1000, height: 1000 };
/** A floor fitted beside the others: its image begins 400 px into the world. */
const FITTED = { x: 1, y: 1, offset: { x: 400, y: 400 } };

interface Box { x: number; y: number; width: number; height: number }
const veil = (fog: Box | null, more: Partial<PartlyCovered> = {}): PartlyCovered => {
  const operations: Record<string, FogOperation> = fog === null ? {} : { a: { id: 'a', kind: 'fog', timestamp: 1, isErasing: false, type: 'rectangle', ...fog } };
  return { fog: [], covered: fogCoverage(operations), look: PLAIN_FOG_LOOK, placement: {}, ...more };
};
const square = (x: number, y: number, side: number): { x: number; y: number }[] => [{ x, y }, { x: x + side, y }, { x: x + side, y: y + side }, { x, y: y + side }];
const lit = (ambient: number, more: Partial<WorldMapLight> = {}): Partial<PartlyCovered> => ({ light: { ambient: { ambient }, zones: [], zoneEdge: 35, lights: [], ...more } });
const lamp = (x: number, y: number): GroundLight => ({ colour: '#ffffff', intensity: 1, reach: { origin: { x, y }, polygon: square(x - 20, y - 20, 40), bright: 20, dim: 20 } });
/** A memory of 100 × 100 cells of which only cell (`x`, `y`) is remembered. */
const remembered = (x: number, y: number): Partial<PartlyCovered> => {
  const alpha = new Uint8Array(10_000);
  alpha[y * 100 + x] = 255;
  return { memory: { memories: { own: new Map([['ana', { mask: 'm', remembered: { width: 100, height: 100, alpha } }]]) } } };
};

describe('whether a floor shows a player anything', () => {
  it('is no where fog covers all of its image, though not the margin before an image placed further in', () => {
    expect(showsAnything(veil({ x: 400, y: 400, width: 1000, height: 1000 }), IMAGE, FITTED, 'ana')).toBe(false);
    expect(showsAnything(veil({ x: 400, y: 400, width: 1000, height: 990 }), IMAGE, FITTED, 'ana')).toBe(true);
  });

  it('is no on a floor without a light in it, or whose only lights fog covers', () => {
    expect(showsAnything(veil(null, lit(0)), IMAGE, { x: 1, y: 1 }, 'ana')).toBe(false);
    expect(showsAnything(veil(null, lit(0.8)), IMAGE, { x: 1, y: 1 }, 'ana')).toBe(true);
    // A lamp whose shine is smaller than the places looked at still shows.
    expect(showsAnything(veil(null, lit(0, { lights: [lamp(503, 507)] })), IMAGE, { x: 1, y: 1 }, 'ana')).toBe(true);
    expect(showsAnything(veil({ x: 0, y: 0, width: 600, height: 1000 }, lit(0, { lights: [lamp(503, 507)] })), IMAGE, { x: 1, y: 1 }, 'ana')).toBe(false);
    // One off the image shows none of it.
    expect(showsAnything(veil(null, lit(0, { lights: [lamp(100, 100)] })), IMAGE, FITTED, 'ana')).toBe(false);
  });

  it('is no where fog took back all this player explored, and yes to them alone where some of it is open', () => {
    const left = { x: 0, y: 0, width: 500, height: 1000 };
    expect(showsAnything(veil(left, remembered(20, 50)), IMAGE, { x: 1, y: 1 }, 'ana')).toBe(false);
    expect(showsAnything(veil(left, remembered(80, 50)), IMAGE, { x: 1, y: 1 }, 'ana')).toBe(true);
    expect(showsAnything(veil(left, remembered(80, 50)), IMAGE, { x: 1, y: 1 }, 'ben')).toBe(false);
  });
});
