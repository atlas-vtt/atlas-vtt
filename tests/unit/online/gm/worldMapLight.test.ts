// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAIN_FOG_LOOK } from '../../../../src/app/fog/fogLook';
import type { WorldMapTree } from '../../../../src/app/online/gm/book/worldMapGate.ts';
import { worldMapOf } from '../../../../src/app/online/gm/book/worldMapLevels.ts';
import { MAX_FOG_POINTS } from '../../../../src/app/online/protocol/index.ts';
import { tableControlsStore } from '../../../../src/app/stores/tableControlsStore';
import { editScene } from '../../../helpers/worldMapVault';
import type { InMemoryApp } from '../../../mocks/inMemoryVault';
import { handed, litWorld, signsAcross } from './litWorld.ts';

afterEach(() => {
  vi.restoreAllMocks();
  tableControlsStore.setState({ playMode: 'table' });
});

const DARKNESS = { bright: 0, dim: 30, color: '#000000', intensity: 1, animation: 'none', darkness: true };
const CAVE = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }];

/** The lit world map in daylight with no token that sees on it, and `objects` added to what it holds. */
async function daylightWorld(objects: Record<string, unknown>): Promise<InMemoryApp> {
  const memory = await litWorld();
  editScene(memory, 'World', (scene) => {
    Object.assign(scene.state.objects, { tokens: {}, ...objects });
    scene.state.lighting = { enabled: true, ambient: 0.8 };
  });
  return memory;
}

describe('a lit map of the book players see all of', () => {
  it.each([
    ['a placed darkness the GM switched off', { lights: { gloom: { id: 'gloom', x: 900, y: 500, hidden: true, emission: DARKNESS } } }],
    ['a darkness that waits for dusk', { lights: { gloom: { id: 'gloom', x: 900, y: 500, activeBelowAmbient: 0.3, emission: DARKNESS } } }],
    ['a darkness carried by a token hidden from players', { tokens: { shade: { id: 'shade', kind: 'npc', name: 'Shade', x: 900, y: 500, isHidden: true, light: DARKNESS } } }],
    ['a darkness carried by a token off the map', { tokens: { shade: { id: 'shade', kind: 'npc', name: 'Shade', x: 900, y: 500, offMap: true, light: DARKNESS } } }],
    ['a kept cone that holds a darkness, which only a circle can be', { measures: { gloom: { id: 'gloom', kind: 'measure', shape: 'cone', points: [{ x: 900, y: 500 }, { x: 990, y: 500 }], light: DARKNESS } } }],
  ])('shows it by its light, all its pins with it, under %s: the table gives players no darkness there', async (_case, objects) => {
    const lit = (await handed(await daylightWorld(objects), ['ana'])).get('ana');
    expect(lit?.map.veil?.light).toEqual({ ambient: 0.8 });
    expect(signsAcross(lit)).toEqual([200, 900]);
  });

  it('shows it dark under a darkness the table gives players, whatever carries it', async () => {
    const shining = [
      { lights: { gloom: { id: 'gloom', x: 900, y: 500, emission: DARKNESS } } },
      { tokens: { shade: { id: 'shade', kind: 'npc', name: 'Shade', x: 900, y: 500, light: DARKNESS } } },
      { measures: { gloom: { id: 'gloom', kind: 'measure', shape: 'circle', points: [{ x: 900, y: 500 }, { x: 990, y: 500 }], light: DARKNESS } } },
    ];
    for (const objects of shining) {
      const dark = (await handed(await daylightWorld(objects), ['ana'])).get('ana');
      expect(dark?.map.veil?.light).toBeUndefined();
      expect(dark?.map.veil?.memory).toEqual({});
      expect(signsAcross(dark)).toEqual([]);
    }
  });

  it('shows it dark where a wall stops light on a floor with light zones, since the table ends a zone\'s light at walls the book does not have', async () => {
    const zones = { cave: { id: 'cave', kind: 'light-zone', polygon: CAVE, ambient: 0 } };
    const wall = (more: Record<string, unknown>): Record<string, unknown> => ({ w: { id: 'w', kind: 'wall', type: 'wall', p1: { x: 0, y: 400 }, p2: { x: 400, y: 400 }, ...more } });
    const walled = (await handed(await daylightWorld({ lightZones: zones, walls: wall({}) }), ['ana'])).get('ana');
    expect(walled?.map.veil?.light).toBeUndefined();
    expect(walled?.map.veil?.memory).toEqual({});
    expect(signsAcross(walled)).toEqual([]);
    // A window, and a door left open, let light through: the zones go with the light as the table draws them where no wall is.
    for (const passes of [{ blocks: 'movement' }, { type: 'door', closed: false }]) {
      const open = (await handed(await daylightWorld({ lightZones: zones, walls: wall(passes) }), ['ana'])).get('ana');
      expect(open?.map.veil?.light?.zones).toEqual([{ polygon: [0, 0, 400, 0, 400, 400, 0, 400], ambient: 0 }]);
      expect(signsAcross(open)).toEqual([900]);
    }
  });

  it('carries no light, zone or memory where fog covers all of it: fog that cannot be read covers the whole map', async () => {
    const zones = { cave: { id: 'cave', kind: 'light-zone', polygon: CAVE, ambient: 0 } };
    const memory = await daylightWorld({ lightZones: zones, fog: { bad: { id: 'bad', kind: 'fog', type: 'blot', timestamp: 1, isErasing: false } } });
    const veil = (await handed(memory, ['ana'])).get('ana')?.map.veil;
    expect(veil?.fog).toBeNull();
    expect(veil?.light).toBeUndefined();
    expect(veil?.memory).toBeUndefined();
  });
});

describe('the fog and light zones of the book\'s maps', () => {
  it('count together against one message\'s room: a map past it goes covered whole, without its zones', () => {
    const open = { shape: [], covers: (): boolean => false };
    const lasso = (count: number): { type: 'lasso'; erase: boolean; points: number[] } => ({ type: 'lasso', erase: false, points: Array.from({ length: count }, (_, index) => index % 100) });
    const corners = Array.from({ length: 64 }, (_, index) => ({ x: 100 + 50 * Math.cos(index / 10), y: 100 + 50 * Math.sin(index / 10) }));
    const zones = Array.from({ length: 64 }, (_, index) => ({ id: `z${index}`, kind: 'light-zone' as const, polygon: corners, ambient: 0 }));
    const tree: WorldMapTree = {
      root: 'world',
      levels: [
        { key: 'world', title: 'World', image: 'w', stretch: { x: 1, y: 1 }, entrances: [{ x: 500, y: 500, to: 'cave' }], veil: { fog: [lasso(MAX_FOG_POINTS - 6)], covered: open, look: PLAIN_FOG_LOOK, placement: {} } },
        { key: 'cave', title: 'Cave', image: 'c', stretch: { x: 1, y: 1 }, entrances: [], veil: { fog: [], covered: open, look: PLAIN_FOG_LOOK, placement: {}, light: { ambient: { ambient: 1 }, zones, zoneEdge: 35 } } },
      ],
    };
    const image = { image: { hash: 'a'.repeat(64), size: 10, mime: 'image/png', id: 'e'.repeat(64) }, width: 1000, height: 1000 };
    const file = worldMapOf(tree, new Map([['world', '1'.repeat(24)], ['cave', '2'.repeat(24)]]), { image: () => image, veils: { viewer: 'ana', art: () => ({ memory: null }) } });
    expect(file?.map.maps?.[0]?.veil).toEqual({ fog: null });
  });
});
