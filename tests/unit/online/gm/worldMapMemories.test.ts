// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsService } from '../../../../src/app/services/SettingsService';
import { tableControlsStore } from '../../../../src/app/stores/tableControlsStore';
import { floorMemoryFolder } from '../../../../src/app/campaigns/exploredFolders';
import { campaignMemories } from '../../../../src/app/plugin/campaignMemories';
import { WorldMapReads } from '../../../../src/app/services/worldMapReads';
import { ART, editScene, path } from '../../../helpers/worldMapVault';
import type { InMemoryApp } from '../../../mocks/inMemoryVault';
import { memoryCampaigns } from '../../../mocks/memoryCampaigns';
import { ANA_PNG, BEN_PNG, campaignFolder, decode, handed, litWorld, signsAcross } from './litWorld.ts';

afterEach(() => {
  vi.restoreAllMocks();
  tableControlsStore.setState({ playMode: 'table' });
});

describe('a scene\'s other floor, left unset by the GM', () => {
  /** The world with a cellar beside it, of which Ana alone explored something. */
  async function withCellar(onPlayersMap?: boolean): Promise<InMemoryApp> {
    const memory = await litWorld();
    editScene(memory, 'World', (scene) => {
      scene.version = 5;
      scene.state.levels = [
        { id: 'surface', name: 'Surface', elevation: { bottom: 0, top: 10 }, background: `${ART}/world.webp` },
        { id: 'cellar', name: 'Cellar', elevation: { bottom: -10, top: 0 }, background: `${ART}/house.webp`, ...(onPlayersMap !== undefined && { onPlayersMap }) },
      ];
    });
    await memory.app.vault.createBinary(`${floorMemoryFolder(campaignFolder('one'), path('World'), 'cellar')}/ana.png`, ANA_PNG.buffer);
    return memory;
  }
  const floorsOf = async (memory: InMemoryApp): Promise<(number | undefined)[]> => {
    const files = await handed(memory, ['ana', 'ben']);
    return ['ana', 'ben'].map((player) => files.get(player)?.map.floors?.[0]?.length);
  };

  it('is offered to the player who explored some of it and to no other, and to nobody once switched off', async () => {
    expect(await floorsOf(await withCellar())).toEqual([2, undefined]);
    expect(await floorsOf(await withCellar(false))).toEqual([undefined, undefined]);
  });

  it('is told apart in Scene Levels as explored, by the same reading of the players\' memories', async () => {
    const memory = await withCellar();
    const reads = new WorldMapReads(decode).begin();
    const scene = (await reads.scene(memory.app, path('World')))!;
    const memories = campaignMemories(memory.app, 'one', () => memoryCampaigns([{ id: 'one', name: 'one', createdAt: 1, worldMap: 'world' }]));
    expect([...await reads.explored(path('World'), scene, memories)]).toEqual(['cellar']);
    editScene(memory, 'World', ({ state }) => { state.lighting = { enabled: false, ambient: 0 }; });
    expect([...await reads.explored(path('World'), (await reads.scene(memory.app, path('World')))!, memories)]).toEqual([]);
  });
});

describe('a lit map of the book under each player\'s own sight', () => {
  it('shows each player only what they explored themselves, and a player who explored nothing darkness', async () => {
    const files = await handed(await litWorld(), ['ana', 'ben', 'cal']);
    expect(signsAcross(files.get('ana'))).toEqual([200]);
    expect(files.get('ana')?.map.veil?.memory?.mask?.size).toBe(ANA_PNG.length);
    expect(signsAcross(files.get('ben'))).toEqual([900]);
    expect(files.get('ben')?.map.veil?.memory?.mask?.size).toBe(BEN_PNG.length);
    expect(signsAcross(files.get('cal'))).toEqual([]);
    expect(files.get('cal')?.map.veil?.memory).toEqual({});
  });

  it('shows everyone the party\'s memory under the GM\'s shared vision', async () => {
    const memory = await litWorld();
    new SettingsService(memory.app).set('localPlayerView', { sharedVision: true });
    const files = await handed(memory, ['ana', 'cal']);
    for (const player of ['ana', 'cal']) {
      expect(signsAcross(files.get(player))).toEqual([200, 900]);
      expect(files.get(player)?.map.veil?.memory?.mask?.size).toBe(8);
    }
  });

  it('shows everyone the party\'s memory in remote play, where every player sees by the party\'s eyes', async () => {
    const memory = await litWorld();
    tableControlsStore.setState({ playMode: 'remote' });
    const files = await handed(memory, ['ana', 'cal']);
    for (const player of ['ana', 'cal']) {
      expect(signsAcross(files.get(player))).toEqual([200, 900]);
      expect(files.get(player)?.map.veil?.memory?.mask?.size).toBe(8);
    }
  });

  it('shows everyone all of it as its light shows it where no token on the scene has sight, as the table does', async () => {
    const memory = await litWorld();
    editScene(memory, 'World', (scene) => {
      (scene.state.objects as Record<string, unknown>).tokens = {};
      scene.state.lighting = { enabled: true, ambient: 0.4, ambientColor: '#FFEEDD' };
    });
    const lit = (await handed(memory, ['ana'])).get('ana');
    expect(lit?.map.veil?.light).toEqual({ ambient: 0.4, colour: '#ffeedd' });
    expect(lit?.map.veil?.memory).toBeUndefined();
    expect(signsAcross(lit)).toEqual([200, 900]);

    // No light at all: the table shows players a black map, and no pin on it.
    editScene(memory, 'World', (scene) => { scene.state.lighting = { enabled: true, ambient: 0 }; });
    const dark = (await handed(memory, ['ana'])).get('ana');
    expect(dark?.map.veil?.light).toEqual({ ambient: 0 });
    expect(signsAcross(dark)).toEqual([]);
  });

  it('keeps dark what a darker light zone darkens at the table: its shape goes with the light, and nothing that stands in it', async () => {
    const memory = await litWorld();
    editScene(memory, 'World', (scene) => {
      (scene.state.objects as Record<string, unknown>).tokens = {};
      (scene.state.objects as Record<string, unknown>).lightZones = { cave: { id: 'cave', kind: 'light-zone', polygon: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }], ambient: 0 } };
      scene.state.lighting = { enabled: true, ambient: 0.8 };
    });
    const lit = (await handed(memory, ['ana'])).get('ana');
    // The zone's soft edge reaches half a cell (the grid's 70 px) past its outline, as the table draws it.
    expect(lit?.map.veil?.light).toEqual({ ambient: 0.8, zones: [{ polygon: [0, 0, 400, 0, 400, 400, 0, 400], ambient: 0 }], zoneEdge: 35 });
    expect(signsAcross(lit)).toEqual([900]);
    // The way into Town stands in the dark zone.
    expect((lit?.map.maps ?? []).map((map) => map.title)).toEqual([]);
  });

  it('shows a lit map with magical darkness on it dark all over, since its darkness cannot be drawn as the table does', async () => {
    const memory = await litWorld();
    editScene(memory, 'World', (scene) => {
      (scene.state.objects as Record<string, unknown>).tokens = {};
      (scene.state.objects as Record<string, unknown>).lights = { gloom: { id: 'gloom', x: 900, y: 500, emission: { bright: 0, dim: 30, color: '#000000', intensity: 1, animation: 'none', darkness: true } } };
      scene.state.lighting = { enabled: true, ambient: 0.8 };
    });
    const dark = (await handed(memory, ['ana'])).get('ana');
    expect(dark?.map.veil?.light).toBeUndefined();
    expect(dark?.map.veil?.memory).toEqual({});
    expect(signsAcross(dark)).toEqual([]);
    expect((dark?.map.maps ?? []).map((map) => map.title)).toEqual([]);
  });
});
