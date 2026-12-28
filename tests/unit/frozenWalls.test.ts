import { describe, expect, it } from 'vitest';
import type { WallSegment } from '../../src/app/types/wallTypes';
import { areaParts } from '../../src/app/vision/areaReach';
import { doorsOf } from '../../src/app/vision/doorSight';
import { neverChange } from '../../src/app/vision/frozenWalls';
import { pointInPolygon } from '../../src/app/vision/visibility';

const solid = (): WallSegment => ({ id: 'w', kind: 'wall', type: 'solid', p1: { x: 50, y: -65 }, p2: { x: 50, y: 65 } });

describe('what is kept of a list of walls', () => {
  it('is kept only where nothing in the list can be written', () => {
    const wall = solid();
    expect(neverChange([wall])).toBe(false);
    expect(neverChange(Object.freeze([wall]))).toBe(false);
    expect(neverChange(Object.freeze([Object.freeze(wall)]))).toBe(false);
    expect(neverChange(Object.freeze([Object.freeze({ ...wall, p1: Object.freeze(wall.p1), p2: Object.freeze(wall.p2) })]))).toBe(true);
  });

  it('is asked again for a frozen list whose walls are written', () => {
    const wall = solid(), list = Object.freeze([wall]);
    const triangle = [{ x: 0, y: 0 }, { x: 0, y: 2 }, { x: 1, y: 1 }], sampling = { spacing: 10, clearance: 1 };
    const lights = (): boolean => areaParts(triangle, 200, list, sampling).some(({ polygon }) => pointInPolygon({ x: 100, y: 0 }, polygon));
    expect([doorsOf(list).length, lights()]).toEqual([0, false]);
    wall.direction = 'right';
    expect(lights()).toBe(false);
    wall.type = 'door';
    expect(doorsOf(list)).toEqual([wall]);
    // Frozen only now: nothing of what was asked before counts.
    wall.type = 'solid';
    doorsOf(list);
    wall.type = 'door';
    Object.freeze(wall.p1);
    Object.freeze(wall.p2);
    Object.freeze(wall);
    expect(doorsOf(list)).toEqual([wall]);
  });
});
