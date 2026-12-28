import { describe, expect, it } from 'vitest';
import { sharedLightingScene } from '../../../../src/app/online/gm/sceneInputs.ts';
import { parseGmMessage } from '../../../../src/app/online/protocol/index.ts';
import type { WallSegment } from '../../../../src/app/types/wallTypes';
import { GENERIC_SOURCE } from './gmLighting.ts';
import { sceneState } from './shareHarness.ts';

const wall = (id: string, x: number, changes: Partial<WallSegment> = {}): WallSegment => ({ id, kind: 'wall', type: 'solid', p1: { x, y: 0 }, p2: { x, y: 100 }, ...changes });

function told(walls: readonly WallSegment[]): ReturnType<typeof sharedLightingScene> {
  const state = sceneState({});
  return sharedLightingScene({ ...state, objects: { ...state.objects, walls: Object.fromEntries(walls.map((entry) => [entry.id, entry])) } }, GENERIC_SOURCE.rules(), GENERIC_SOURCE.measurement());
}

describe('what players are told stops their tokens', () => {
  it('names a window by its ends alone, apart from the walls light and sight are drawn by', () => {
    const scene = told([wall('w', 0), wall('window', 10, { blocks: 'movement' })]);
    expect(scene.walls).toEqual([{ p: [0, 0, 0, 100] }]);
    expect(scene.stops).toEqual([[10, 0, 10, 100]]);
    const message = { t: 'lighting', scene: 's', ...scene };
    expect(parseGmMessage(JSON.parse(JSON.stringify(message)))).toEqual(message);
  });

  it('says nothing of a secret door: closed it is a wall like any other, and one that stops tokens alone only a stop', () => {
    const scene = told([wall('secret', 0, { type: 'secret-door', closed: true, locked: true }), wall('grate', 10, { type: 'secret-door', closed: true, blocks: 'movement' })]);
    expect(scene.walls).toEqual([{ p: [0, 0, 0, 100] }]);
    expect(scene.stops).toEqual([[10, 0, 10, 100]]);
  });

  it('leaves out an open grate, and the field where nothing stops tokens alone', () => {
    expect(told([wall('grate', 10, { type: 'door', closed: false, blocks: 'movement' })])).not.toHaveProperty('stops');
  });

  it('keeps the light of a scene whose stops cannot be read', () => {
    const scene = told([wall('w', 0)]);
    expect(parseGmMessage({ t: 'lighting', scene: 's', ...scene, stops: [[0, 0, 1]] })).toEqual({ t: 'lighting', scene: 's', ...scene });
  });
});
