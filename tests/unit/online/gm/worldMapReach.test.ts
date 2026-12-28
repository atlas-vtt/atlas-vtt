// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssetRef } from '../../../../src/app/online/protocol/index.ts';
import { CampaignPlay } from '../../../../src/app/campaigns/campaignPlay';
import type { AssetStoring } from '../../../../src/app/online/gm/assets/assetUses.ts';
import { sentOf } from '../../../../src/app/online/gm/book/sentBook.ts';
import { WorldMaps } from '../../../../src/app/online/gm/book/worldMap.ts';
import { worldMapOf } from '../../../../src/app/online/gm/book/worldMapLevels.ts';
import { WorldMapForms } from '../../../../src/app/online/gm/book/worldMapForms.ts';
import { WorldMapSigns } from '../../../../src/app/online/gm/book/worldMapSigns.ts';
import type { MaskDecoder } from '../../../../src/app/online/gm/exploredMaskAlpha.ts';
import { campaignWorldMapGate } from '../../../../src/app/plugin/campaignWorldMapGate';
import { SettingsService } from '../../../../src/app/services/SettingsService';
import { worldMapTree } from '../../../../src/app/services/worldMapTree';
import { ART, editScene, vaultWithEvents, type SceneJson } from '../../../helpers/worldMapVault';
import type { InMemoryApp } from '../../../mocks/inMemoryVault';
import { memoryCampaigns } from '../../../mocks/memoryCampaigns';
import { fakeStoring } from './fakeStoring.ts';
import { png } from './fakeTable.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const MASK = 'data:image/png;base64,iVBORw0KGgo=';
const rectangle = (x: number, y: number, width: number, height: number): Record<string, unknown> => ({ id: 'fog-1', kind: 'fog', type: 'rectangle', timestamp: 1, isErasing: false, x, y, width, height });
/** Each map's image, of its own size, so what is stored tells which it is. */
const SIZES: Record<string, number> = { world: 1000, town: 400, house: 300, secret: 200 };
const imageOf = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(png(SIZES[/(\w+)\.webp$/.exec(path)?.[1] ?? ''] ?? 50, 50));

/** The pin into the secret cave at (10, 10) shown to players, before the pin into the town, and fog over it. */
function fogOverSecret(scene: SceneJson): void {
  const { pins } = scene.state.objects;
  scene.state.objects.pins = { 'pin-1': { ...pins['pin-1']!, gmOnly: false }, 'pin-0': pins['pin-0']! };
  scene.state.objects.fog['fog-1'] = rectangle(0, 0, 60, 60);
}

/** A store that remembers which map images (by path) and which other images (by size in bytes) it was handed. */
function recordingStore(): AssetStoring & { readonly maps: string[]; readonly images: number[] } {
  const store = fakeStoring();
  const maps: string[] = [];
  const images: number[] = [];
  return {
    ...store, maps, images,
    mapRef: (bytes, mime, path) => { maps.push(path ?? ''); return store.mapRef(bytes, mime, path); },
    refOf: (bytes, mime, use, path) => { images.push(bytes.length); return store.refOf(bytes, mime, use, path); },
  };
}

/** Asks `get` until it answers, or two seconds passed. */
async function settled<T>(get: () => T | undefined): Promise<T | undefined> {
  const until = Date.now() + 2000;
  let answer = get();
  while (answer === undefined && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    answer = get();
  }
  return answer;
}

function worldMaps(memory: InMemoryApp, stored: AssetStoring): WorldMaps {
  return new WorldMaps({
    stat: (path) => ({ mtime: 1, size: imageOf(path).length }),
    readImage: (path) => Promise.resolve({ bytes: imageOf(path), mime: 'image/png' }),
    source: async () => (await worldMapTree(memory.app, 'world', 32))?.tree ?? 'no-image',
    read: () => undefined,
    stored,
  });
}

describe('the maps of the book that are read and sent', () => {
  it('spends no map of the book on one reached only through fog', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'World', fogOverSecret);
    const read = await worldMapTree(memory.app, 'world', 1);
    expect(read?.tree.levels.map((level) => level.key)).toEqual(['world', 'town']);
  });

  it('shows a pin into a map players cannot be sent as a closed way, and under fog not at all', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'Town', (scene) => { scene.state.background = null; });
    const open = worldMaps(memory, recordingStore());
    const world = await settled(() => open.get('tiles', 'ana'));
    expect(world?.map.entrances ?? []).toEqual([]);
    expect(world?.map.locks).toMatchObject([{ icon: 'castle' }, { icon: 'number', label: '3' }]);
    editScene(memory, 'World', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(0, 0, 60, 60); });
    const covered = worldMaps(memory, recordingStore());
    const fogged = await settled(() => covered.get('tiles', 'ana'));
    expect(fogged?.map.locks).toMatchObject([{ icon: 'castle' }]);
  });

  it('shows every pin of a map with more ways than a book takes: those past them closed', async () => {
    const memory = vaultWithEvents();
    const { tree } = await worldMapTree(memory.app, 'world', 32);
    const [world, town] = tree!.levels;
    const ways = Array.from({ length: 34 }, (_, at) => ({ x: 10 * (at + 1), y: 10, to: `town-${at}` }));
    const many = { root: 'world', levels: [{ ...world!, entrances: ways }, ...ways.map(({ to }) => ({ ...town!, key: to, entrances: [] }))] };
    const image = { image: { hash: 'a'.repeat(64), size: 1, mime: 'image/png', id: 'a'.repeat(24) }, width: 1000, height: 50 };
    const file = worldMapOf(many, new Map(many.levels.map(({ key }) => [key, key])), { image: () => image });
    expect([file?.map.entrances?.length, file?.map.locks?.length]).toEqual([24, 10]);
  });

  it('reads and stores no image or memory of a map no page may be handed', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'World', fogOverSecret);
    editScene(memory, 'Secret', (scene) => {
      scene.state.lighting = { enabled: true, ambient: 0 };
      scene.state.exploredMask = MASK;
    });
    const stored = recordingStore();
    const maps = worldMaps(memory, stored);
    // A page that draws no veils is handed no fogged world map: nothing of it is stored for it.
    expect(await settled(() => maps.get('tiles'))).toBeNull();
    expect(stored.maps).toEqual([]);
    const veiled = await settled(() => maps.get('tiles', 'ana'));
    expect(veiled?.map.maps?.map((map) => map.title)).toEqual(['Town', 'House']);
    expect(stored.maps.some((path) => path.endsWith('secret.webp'))).toBe(false);
    expect(stored.images).toEqual([]);
  });

  it('asks for the images of the maps reached together, so the book waits for the slowest alone, not for each in turn', async () => {
    const memory = vaultWithEvents();
    const asked: string[] = [];
    const maps = new WorldMaps({
      stat: (path) => ({ mtime: 1, size: imageOf(path).length }),
      // No image is read while the test runs.
      readImage: (path) => { asked.push(path); return new Promise(() => undefined); },
      source: async () => (await worldMapTree(memory.app, 'world', 32))?.tree ?? 'no-image',
      read: () => undefined,
      stored: fakeStoring(),
    });
    await settled(() => (maps.get('tiles') === undefined && asked.length > 0 ? true : undefined));
    expect(asked.map((path) => /(\w+)\.webp$/.exec(path)?.[1])).toEqual(['world', 'town', 'house']);
  });

  it('hands out the same map while nothing changed, so an idle poll writes none of its fog again', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'World', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(0, 0, 60, 60); });
    const forms = new WorldMapForms(worldMaps(memory, fakeStoring()), new WorldMapSigns(() => 'c'.repeat(24)));
    forms.draws('ana', { tiles: true, fog: true });
    const online = new Set(['ana']);
    await settled(() => forms.read(online, new Map()) || undefined);
    const first = forms.of('ana');
    expect(first?.map.veil).toBeDefined();
    sentOf(null, [], first ?? null, [], undefined);
    const written = vi.spyOn(JSON, 'stringify');
    for (let poll = 0; poll < 3; poll++) {
      forms.read(online, new Map());
      sentOf(null, [], forms.of('ana') ?? null, [], undefined);
    }
    expect(written.mock.calls.filter(([value]) => typeof value === 'object' && value !== null && 'veil' in value)).toEqual([]);
  });

  it('reads again only what a saved scene changed, and hears no other scene\'s picture', async () => {
    const memory = vaultWithEvents();
    // Each lit, with a token that sees on it, and a memory of its own that remembers all of it, which the party sees under shared vision.
    ['World', 'Town', 'House'].forEach((name, index) => editScene(memory, name, (scene) => {
      scene.state.lighting = { enabled: true, ambient: 0 };
      scene.state.exploredMask = `data:image/png;base64,iVBORw0KGgo${'ABC'[index]}`;
      (scene.state.objects as Record<string, unknown>).tokens = { hero: { id: 'hero', kind: 'character', name: 'Hero', x: 1, y: 1, vision: { enabled: true } } };
    }));
    new SettingsService(memory.app).set('localPlayerView', { sharedVision: true });
    const decodes = vi.fn<MaskDecoder>(() => Promise.resolve({ width: 1, height: 1, alpha: new Uint8Array([255]) }));
    const play = CampaignPlay.forApp(memory.app);
    play.play('one');
    const gate = campaignWorldMapGate(memory.app, () => play, () => memoryCampaigns([{ id: 'one', name: 'one', createdAt: 1, worldMap: 'world' }]), decodes);
    await gate.worldMap();
    expect(decodes).toHaveBeenCalledTimes(3);

    editScene(memory, 'Town', (scene) => { scene.state.objects.fog['fog-1'] = rectangle(0, 0, 6, 7); });
    decodes.mockClear();
    await gate.worldMap();
    expect(decodes).not.toHaveBeenCalled();

    const heard = vi.fn();
    gate.onChange(heard);
    const pictureChanged = vi.mocked(memory.app.workspace.on).mock.calls.find(([name]) => name === 'atlas-vtt:scene-thumbnail-updated')?.[1] as ((mapPath: string) => void) | undefined;
    pictureChanged?.(`${ART}/elsewhere.atlasmap`);
    expect(heard).not.toHaveBeenCalled();
    pictureChanged?.('atlas-vtt/collections/dungeon/scenes/Town.atlasmap');
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
