// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignPlay } from '../../../../src/app/campaigns/campaignPlay';
import { WorldMaps } from '../../../../src/app/online/gm/book/worldMap.ts';
import { WorldMapForms } from '../../../../src/app/online/gm/book/worldMapForms.ts';
import type { WorldMapTree } from '../../../../src/app/online/gm/book/worldMapGate.ts';
import type { WorldMapFile } from '../../../../src/app/online/gm/book/worldMapLevels.ts';
import { WorldMapSigns } from '../../../../src/app/online/gm/book/worldMapSigns.ts';
import type { MaskAlpha, MaskDecoder } from '../../../../src/app/online/gm/exploredMaskAlpha.ts';
import { campaignWorldMapGate } from '../../../../src/app/plugin/campaignWorldMapGate';
import { SettingsService } from '../../../../src/app/services/SettingsService';
import { worldMapTree } from '../../../../src/app/services/worldMapTree';
import { WorldMapReads } from '../../../../src/app/services/worldMapReads';
import { editScene, vaultWithEvents } from '../../../helpers/worldMapVault';
import type { InMemoryApp } from '../../../mocks/inMemoryVault';
import { memoryCampaigns } from '../../../mocks/memoryCampaigns';
import { fakeStoring } from './fakeStoring.ts';
import { png } from './fakeTable.ts';

afterEach(() => { vi.restoreAllMocks(); });

const IMAGE = new Uint8Array(png(1000, 1000));
const CROWN = 'a'.repeat(24);
const EGGS = 'b'.repeat(24);
const MASK = 'data:image/png;base64,iVBORw0KGgo=';
/** The party remembers the left half of a map (a memory of two cells, the left one whole). */
const LEFT_HALF: MaskAlpha = { width: 2, height: 1, alpha: new Uint8Array([255, 0]) };
const rectangle = (x: number, y: number, width: number, height: number): Record<string, unknown> => ({ id: 'fog-1', kind: 'fog', type: 'rectangle', timestamp: 1, isErasing: false, x, y, width, height });

/**
 * The vault's world map with quest notes and readable pins besides its entrances: on the world map
 * (1,200 × 1,000 world pixels, its image stretched by 1.2), a readable note at (20, 20) and one at
 * (200, 200), the Crown quest's pin at (25, 25) and the Eggs quest's at (300, 300), a readable pin at
 * (900, 500); the town's pin into the house stands at (5, 6), its pin back at (7, 8).
 */
function campaignVault(): InMemoryApp {
  const memory = vaultWithEvents();
  const notes: Record<string, Record<string, unknown>> = {
    'Quests/Crown.md': { 'atlas-type': 'quest', campaign: 'one', 'atlas-id': CROWN },
    'Quests/Eggs.md': { 'atlas-type': 'quest', campaign: 'one', 'atlas-id': EGGS },
  };
  for (const note of [...Object.keys(notes), 'Notes/Keep.md', 'Notes/Lore.md', 'Notes/Far.md']) memory.files.set(note, '');
  vi.mocked(memory.app.metadataCache.getFileCache).mockImplementation((file) => ({ frontmatter: notes[file.path] }));
  editScene(memory, 'World', (scene) => {
    const { pins } = scene.state.objects;
    pins['pin-2']!.readable = true;
    pins['pin-6'] = { id: 'pin-6', kind: 'pin', x: 200, y: 200, notePath: 'Notes/Keep.md', readable: true };
    pins['pin-7'] = { id: 'pin-7', kind: 'pin', x: 25, y: 25, notePath: 'Quests/Crown.md' };
    pins['pin-8'] = { id: 'pin-8', kind: 'pin', x: 300, y: 300, notePath: 'Quests/Eggs.md' };
    pins['pin-9'] = { id: 'pin-9', kind: 'pin', x: 900, y: 500, notePath: 'Notes/Far.md', readable: true };
  });
  return memory;
}

/** What a page that draws tile pyramids gets of the world map, and one that also draws veils, once both are read. */
async function sent(app: InMemoryApp['app'], decode?: MaskDecoder, sharedVision = false): Promise<{ plain: WorldMapFile | null | undefined; veiled: WorldMapFile | null | undefined }> {
  const maps = new WorldMaps({
    stat: () => ({ mtime: 1, size: IMAGE.length }),
    readImage: () => Promise.resolve({ bytes: IMAGE, mime: 'image/png' }),
    source: async () => (await worldMapTree(app, 'world', 32, new WorldMapReads(decode).begin(), { shared: () => sharedVision, of: () => Promise.resolve(new Map()) })).tree ?? 'no-image',
    read: () => undefined,
    stored: fakeStoring(),
  });
  const forms = new WorldMapForms(maps, new WorldMapSigns(() => 'c'.repeat(24)));
  forms.draws('plain', { tiles: true, fog: false });
  forms.draws('veiled', { tiles: true, fog: true });
  const online = new Set(['plain', 'veiled']);
  // Hashing and storing take more than a few turns on a busy machine: wait up to two seconds.
  const until = Date.now() + 2000;
  while (!forms.read(online, new Map()) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 0));
  return { plain: forms.of('plain'), veiled: forms.of('veiled') };
}

const mapIds = (file: WorldMapFile | null | undefined): string[] => (file?.map.maps ?? []).map((map) => map.title);

describe('a fogged map of the book', () => {
  it('reaches a page that draws veils with its fog, and nothing that stands under it; any other page gets no such world map', async () => {
    const memory = campaignVault();
    editScene(memory, 'World', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(0, 0, 60, 60); });
    editScene(memory, 'Town', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(0, 0, 6, 7); });

    const { plain, veiled } = await sent(memory.app);
    expect(plain).toBeNull();
    const world = veiled?.map;
    expect(world?.veil).toEqual({ fog: [{ type: 'rectangle', erase: false, x: 0, y: 0, width: 60, height: 60 }], stretch: { x: 1.2, y: 1 } });
    // The entrance at (30, 30) and the readable note at (20, 20) stand under the fog; the entrance at (100, 50) and the note at (200, 200) do not.
    expect(world?.entrances?.map((entrance) => [Math.round(entrance.x * 1200), Math.round(entrance.y * 1000), entrance.title])).toEqual([[100, 50, 'Town']]);
    expect(world?.signs?.map((sign) => [Math.round(sign.x * 1200), Math.round(sign.y * 1000)])).toEqual([[200, 200], [900, 500]]);
    expect([...(veiled?.questPlaces.keys() ?? [])]).toEqual([EGGS]);
    // The town leads into the world map and its fog covers the way into the house: the house is reached by nothing players see.
    expect(mapIds(veiled)).toEqual(['Town']);
    const town = world?.maps?.[0];
    expect(town?.veil).toEqual({ fog: [{ type: 'rectangle', erase: false, x: 0, y: 0, width: 6, height: 7 }] });
    expect(town?.entrances.map((entrance) => [Math.round(entrance.x * 1000), Math.round(entrance.y * 1000), entrance.to])).toEqual([[7, 8, world?.id]]);
  });

  it('is left out with every way into it for a page that draws no veils, and shown with its veil to one that does', async () => {
    const memory = campaignVault();
    editScene(memory, 'Town', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(0, 0, 6, 7); });

    const { plain, veiled } = await sent(memory.app);
    expect(plain?.map.veil).toBeUndefined();
    expect(plain?.map.maps).toBeUndefined();
    expect(plain?.map.entrances).toBeUndefined();
    expect(mapIds(veiled)).toEqual(['Town']);
    expect(veiled?.map.maps?.[0]?.veil?.fog).toHaveLength(1);
    // A map is read whatever its own fog, but none reached only through a pin under fog: the house waits until the town's fog is cleared.
    expect((await worldMapTree(memory.app, 'world', 32))?.tree.levels.map((level) => [level.key, level.veil !== undefined])).toEqual([['world', false], ['town', true]]);
  });

  it('of a lit scene under shared vision shows what the party remembers, darkness elsewhere, and no pin where it remembers nothing', async () => {
    const memory = campaignVault();
    editScene(memory, 'World', (scene) => {
      scene.state.lighting = { enabled: true, ambient: 0.2, exploredColor: '#AABBCC' };
      scene.state.exploredMask = MASK;
      // A token on it has sight: players see by eyes there, not all of it.
      (scene.state.objects as Record<string, unknown>).tokens = { hero: { id: 'hero', kind: 'character', name: 'Hero', x: 10, y: 10, vision: { enabled: true } } };
    });

    const { plain, veiled } = await sent(memory.app, () => Promise.resolve(LEFT_HALF), true);
    expect(plain).toBeNull();
    // The memory goes as the eight bytes of the PNG the scene file holds, stored for players.
    expect(veiled?.map.veil).toMatchObject({ fog: [], memory: { mask: { mime: 'image/png', size: 8 }, explored: '#aabbcc' }, stretch: { x: 1.2, y: 1 } });
    // The world is 1,200 pixels wide: the party remembers up to 600, so the pin at 900 is not shown.
    expect(veiled?.map.signs?.map((sign) => Math.round(sign.x * 1200))).toEqual([20, 200]);
    expect([...(veiled?.questPlaces.keys() ?? [])]).toEqual([CROWN, EGGS]);

    // A memory that cannot be read is no memory: all of the map lies in the dark, and no pin of it is shown.
    const blind = await sent(memory.app, () => Promise.resolve(null), true);
    expect(blind.veiled?.map.veil?.memory).toEqual({ explored: '#aabbcc' });
    expect(blind.veiled?.map.entrances).toBeUndefined();
    expect(blind.veiled?.map.signs).toBeUndefined();
  });

  it('whose own world map is fogged whole is still the world map, never none', async () => {
    const memory = campaignVault();
    editScene(memory, 'World', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(-100, -100, 5000, 5000); });
    const play = CampaignPlay.forApp(memory.app);
    play.play('one');
    const gate = campaignWorldMapGate(memory.app, () => play, () => memoryCampaigns([{ id: 'one', name: 'one', createdAt: 1, worldMap: 'world' }]));
    const answer = await gate.worldMap();
    expect(answer !== null && answer !== 'no-image' && answer.levels[0]?.veil?.fog).toEqual([{ type: 'rectangle', erase: false, x: -100, y: -100, width: 5000, height: 5000 }]);

    const { veiled } = await sent(memory.app);
    expect(veiled?.map.entrances).toBeUndefined();
    expect(veiled?.map.signs).toBeUndefined();
    expect(veiled?.questPlaces.size).toBe(0);
  });

  it('is drawn with the GM\'s fog edge, and the world map may be another once that edge changes', async () => {
    const memory = campaignVault();
    const settings = new SettingsService(memory.app);
    settings.set('fogEdge', { style: 'soft', width: 40 });
    editScene(memory, 'World', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(0, 0, 60, 60); });
    expect((await sent(memory.app)).veiled?.map.veil?.edge).toEqual({ style: 'soft', width: 40 });

    const play = CampaignPlay.forApp(memory.app);
    const gate = campaignWorldMapGate(memory.app, () => play, () => memoryCampaigns([]));
    const heard = vi.fn();
    const stop = gate.onChange(heard);
    settings.set('initiativeTurnOptions', { banner: false });
    expect(heard).not.toHaveBeenCalled();
    settings.set('fogEdge', { style: 'crackle', width: 40 });
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('the fog of the book\'s maps', () => {
  it('shares one message\'s room, the world map\'s first: a map past it is covered whole, and nothing of it is shown', async () => {
    const { MAX_FOG_POINTS } = await import('../../../../src/app/online/protocol/index.ts');
    const { worldMapOf } = await import('../../../../src/app/online/gm/book/worldMapLevels.ts');
    const { PLAIN_FOG_LOOK } = await import('../../../../src/app/fog/fogLook');
    const open = { shape: [], covers: (): boolean => false };
    const lasso = (count: number): { type: 'lasso'; erase: boolean; points: number[] } => ({ type: 'lasso', erase: false, points: Array.from({ length: count }, (_, index) => index % 100) });
    const tree: WorldMapTree = {
      root: 'world',
      levels: [
        { key: 'world', title: 'World', image: 'w', stretch: { x: 1, y: 1 }, entrances: [{ x: 500, y: 500, to: 'cave' }], veil: { fog: [lasso(MAX_FOG_POINTS - 6)], covered: open, look: PLAIN_FOG_LOOK, placement: {} } },
        { key: 'cave', title: 'Cave', image: 'c', stretch: { x: 1, y: 1 }, entrances: [{ x: 10, y: 10, to: 'world' }], veil: { fog: [lasso(8)], covered: open, look: PLAIN_FOG_LOOK, placement: {} } },
      ],
    };
    const image = { image: { hash: 'a'.repeat(64), size: 10, mime: 'image/png', id: 'e'.repeat(64) }, width: 1000, height: 1000 };
    const file = worldMapOf(tree, new Map([['world', '1'.repeat(24)], ['cave', '2'.repeat(24)]]), { image: () => image, veils: { viewer: 'ana', art: () => ({ memory: null }) } });
    expect(file?.map.veil?.fog).toHaveLength(1);
    expect(file?.map.maps?.[0]?.veil?.fog).toBeNull();
    expect(file?.map.maps?.[0]?.entrances).toEqual([]);
  });
});
