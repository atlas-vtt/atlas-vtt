import { describe, expect, it } from 'vitest';
import { parseGmMessage } from '../../../../src/app/online/protocol/index.ts';
import { sharedSight } from '../../../../src/app/online/gm/sceneInputs.ts';
import { GENERIC_SIGHT_RULES } from '../../../../src/app/vision/sightRules';
import { sceneState, token } from './shareHarness.ts';

describe('online play shares an area light', () => {
  it('as a light at its middle, its smoulder as a pulse, which every players\' page draws', () => {
    const lava = { id: 'lava', kind: 'light', x: 50, y: 50, area: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], emission: { bright: 10, dim: 30, color: '#ff7a2a', intensity: 1, animation: 'smoulder' } };
    const state = sceneState({ objects: { ...sceneState().objects, lights: { lava } } as never });
    const [shared] = sharedSight({ state, rules: GENERIC_SIGHT_RULES, shown: new Set(), tokenAlias: (id) => id, lightAlias: (id) => id }).lights;
    expect(shared).toMatchObject({ x: 50, y: 50, emission: { bright: 10, dim: 30, animation: 'pulse' } });
    expect(shared).not.toHaveProperty('area');
  });
});

describe('online play shares a beam', () => {
  it('with its softer core, placed or carried, as players read it', () => {
    const lantern = { id: 'lantern', kind: 'light', x: 50, y: 50, rotation: 90, emission: { bright: 20, dim: 40, color: '#ffcc88', intensity: 1, animation: 'none', angle: 60, innerAngle: 25 } };
    const bearer = token('bearer', { x: 300, y: 300, rotation: 180, light: { bright: 10, dim: 20, color: '#ffcc88', intensity: 1, animation: 'none', angle: 90, innerAngle: 40 } });
    const state = sceneState({ objects: { ...sceneState().objects, lights: { lantern }, tokens: { bearer } } as never });
    const sight = sharedSight({ state, rules: GENERIC_SIGHT_RULES, shown: new Set(['bearer']), tokenAlias: () => '0'.repeat(24), lightAlias: () => '1'.repeat(24) });
    const read = parseGmMessage(JSON.parse(JSON.stringify({ t: 'sight', scene: 's', ...sight })));
    if (read?.t !== 'sight') throw new Error('players cannot read the sight inputs');
    expect(read.lights[0]?.emission).toMatchObject({ angle: 60, innerAngle: 25 });
    expect(read.tokens[0]?.light).toMatchObject({ angle: 90, innerAngle: 40 });
  });
});
