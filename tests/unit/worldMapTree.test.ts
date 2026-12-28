// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignPlay } from '../../src/app/campaigns/campaignPlay';
import { campaignWorldMapGate } from '../../src/app/plugin/campaignWorldMapGate';
import { worldMapTree } from '../../src/app/services/worldMapTree';
import { worldMapOf } from '../../src/app/online/gm/book/worldMapLevels';
import type { WorldMapTree } from '../../src/app/online/gm/book/worldMapGate';
import { ART, editScene, path, SCENES, vault, vaultWithEvents, type SceneJson } from '../helpers/worldMapVault';
import { memoryCampaigns } from '../mocks/memoryCampaigns';

afterEach(() => { vi.restoreAllMocks(); });

describe('the maps a world map leads into', () => {
  it('follow the scene links of the pins players may see, each scene once, nearest first, as far as they go', async () => {
    const read = await worldMapTree(vault(), 'world', 32);
    expect(read?.tree?.root).toBe('world');
    expect(read?.tree?.levels.map((level) => [level.key, level.title, level.image])).toEqual([
      ['world', 'World', `${ART}/world.webp`],
      ['town', 'Town', `${ART}/town.webp`],
      ['house', 'House', `${ART}/house.webp`],
    ]);
    const [world, town, house] = read?.tree?.levels ?? [];
    // The GM's hidden pin, a note, a scene that is gone and the map itself lead nowhere.
    expect(world?.entrances).toEqual([{ x: 100, y: 50, to: 'town', icon: 'castle' }, { x: 30, y: 30, to: 'town', icon: 'number', label: '3' }]);
    expect(world?.stretch).toEqual({ x: 1.2, y: 1 });
    // A pin back to the world map is an entrance as well: the page leads back along the path.
    expect(town?.entrances).toEqual([{ x: 5, y: 6, to: 'house', icon: 'pin' }, { x: 7, y: 8, to: 'world', icon: 'pin' }]);
    // A scene without a background has no image to show: it is left out, the pin into it stays for the page to drop.
    expect(house?.entrances).toEqual([{ x: 1, y: 2, to: 'bare', icon: 'pin' }]);
    expect(read?.scenePaths).toEqual([path('World'), path('Town'), path('House'), path('Bare')]);
  });

  it('show an animated map by the video it plays, which players are sent a still of', async () => {
    const memory = vaultWithEvents();
    const video = `${ART}/town.webm`;
    memory.files.set(video, '');
    editScene(memory, 'Town', (scene) => { scene.state.background = video; });
    const levels = (await worldMapTree(memory.app, 'world', 32)).tree?.levels ?? [];
    expect(levels.map((level) => [level.key, level.image])).toEqual([['world', `${ART}/world.webp`], ['town', video], ['house', `${ART}/house.webp`]]);
    // Its own pins lead on as any map's do
    expect(levels[1]?.entrances.map(({ to }) => to)).toEqual(['house', 'world']);
  });

  it('lead on only from the pins of a scene\'s first floor, whose map they stand on', async () => {
    const memory = vaultWithEvents();
    const town = JSON.parse(memory.files.get(path('Town'))!) as { version: number; state: { levels?: unknown; objects: { pins: Record<string, Record<string, unknown>> } } };
    town.version = 5;
    town.state.levels = [
      { id: 'street', name: 'Street', elevation: { bottom: 0, top: 10 }, background: `${ART}/town.webp` },
      { id: 'roofs', name: 'Roofs', elevation: { bottom: 10, top: 20 }, background: `${ART}/house.webp` },
    ];
    town.state.objects.pins['pin-0']!.level = 'roofs';
    memory.files.set(path('Town'), JSON.stringify(town));

    const read = await worldMapTree(memory.app, 'world', 32);
    expect(read?.tree?.levels.find((level) => level.key === 'town')?.entrances).toEqual([{ x: 7, y: 8, to: 'world', icon: 'pin' }]);
    expect(read?.tree?.levels.map((level) => level.key)).toEqual(['world', 'town']);
  });

  it('lead into the floor a pin opens its scene on, a map of its own whose pins lead on', async () => {
    const memory = vaultWithEvents();
    const world = JSON.parse(memory.files.get(path('World'))!) as { state: { objects: { pins: Record<string, Record<string, unknown>> } } };
    world.state.objects.pins['pin-0']!.sceneLevel = 'roofs';
    memory.files.set(path('World'), JSON.stringify(world));
    const town = JSON.parse(memory.files.get(path('Town'))!) as { version: number; state: { levels?: unknown; objects: { pins: Record<string, Record<string, unknown>> } } };
    town.version = 5;
    town.state.levels = [
      { id: 'street', name: 'Street', elevation: { bottom: 0, top: 10 }, background: `${ART}/town.webp` },
      // A floor's map may lie anywhere in the vault, as the scene's own does.
      { id: 'roofs', name: 'Roofs', elevation: { bottom: 10, top: 20 }, background: 'Elsewhere/roofs.webp', alignment: { offset: { x: 70, y: 0 }, scale: 2 } },
      { id: 'attic', name: 'Attic', elevation: { bottom: 20, top: 30 } },
    ];
    town.state.objects.pins['pin-0']!.level = 'roofs';
    memory.files.set(path('Town'), JSON.stringify(town));

    const read = await worldMapTree(memory.app, 'world', 32);
    const levels = read?.tree?.levels ?? [];
    expect(levels.map((level) => [level.key, level.title, level.image])).toEqual([
      ['world', 'World', `${ART}/world.webp`],
      ['town#roofs', 'Town', 'Elsewhere/roofs.webp'],
      ['town', 'Town', `${ART}/town.webp`],
      ['house', 'House', `${ART}/house.webp`],
    ]);
    expect(levels[0]?.entrances).toEqual([{ x: 100, y: 50, to: 'town#roofs', icon: 'castle' }, { x: 30, y: 30, to: 'town', icon: 'number', label: '3' }]);
    // The floor's own pins lead on, placed on its map as the floor's alignment draws it.
    expect(levels[1]?.entrances).toEqual([{ x: 5, y: 6, to: 'house', icon: 'pin' }]);
    expect(levels[1]?.stretch).toMatchObject({ x: 2, y: 2, offset: { x: 70, y: 0 } });
    expect(levels[2]?.entrances).toEqual([{ x: 7, y: 8, to: 'world', icon: 'pin' }]);
    expect(read?.scenePaths).toEqual([path('World'), path('Town'), path('House'), path('Bare')]);
  });

  it('place the quests whose notes the pins players may see link, each once its note has an id', async () => {
    const memory = vaultWithEvents();
    const crown = 'a'.repeat(24);
    const notes: Record<string, Record<string, unknown>> = {
      'Quests/Crown.md': { 'atlas-type': 'quest', campaign: 'one', 'atlas-id': crown },
      'Quests/Eggs.md': { 'atlas-type': 'quest', campaign: 'one', 'atlas-id': 'b'.repeat(24) },
      'Quests/Ledger.md': { 'atlas-type': 'quest', campaign: 'one' },
      'Notes/Lore.md': { tags: ['lore'] },
    };
    for (const note of Object.keys(notes)) memory.files.set(note, '');
    vi.mocked(memory.app.metadataCache.getFileCache).mockImplementation((file) => ({ frontmatter: notes[file.path] }));
    const world = JSON.parse(memory.files.get(path('World'))!) as { state: { objects: { pins: Record<string, Record<string, unknown>> } } };
    const pins = world.state.objects.pins;
    pins['pin-6'] = { id: 'pin-6', kind: 'pin', x: 60, y: 70, notePath: 'Quests/Crown.md' };
    pins['pin-7'] = { id: 'pin-7', kind: 'pin', x: 80, y: 90, notePath: 'Quests/Crown.md#Reward' };
    pins['pin-8'] = { id: 'pin-8', kind: 'pin', x: 1, y: 1, notePath: 'Quests/Eggs.md', gmOnly: true };
    pins['pin-9'] = { id: 'pin-9', kind: 'pin', x: 2, y: 2, notePath: 'Quests/Ledger.md' };
    memory.files.set(path('World'), JSON.stringify(world));

    const read = await worldMapTree(memory.app, 'world', 32);
    // The GM's own pin places nothing, a quest without an id yet and a note that is no quest neither.
    expect(read?.tree?.levels[0]?.quests).toEqual([{ x: 60, y: 70, id: crown }, { x: 80, y: 90, id: crown }]);
    expect(read?.tree?.levels[0]?.entrances).toEqual([{ x: 100, y: 50, to: 'town', icon: 'castle' }, { x: 30, y: 30, to: 'town', icon: 'number', label: '3' }]);
    expect(read?.tree?.levels[1]).not.toHaveProperty('quests');
    expect(read?.notePaths).toEqual(['Notes/Lore.md', 'Quests/Crown.md', 'Quests/Ledger.md']);

    // The world map may be another once a note its pins link is written: the quest may have its id now.
    const play = CampaignPlay.forApp(memory.app);
    play.play('one');
    const gate = campaignWorldMapGate(memory.app, () => play, () => memoryCampaigns([{ id: 'one', name: 'one', createdAt: 1, worldMap: 'world' }]));
    const changed: ((file: { path: string }) => void)[] = [];
    vi.mocked(memory.app.metadataCache.on).mockImplementation((name: string, callback: (file: { path: string }) => void) => {
      if (name === 'changed') changed.push(callback);
      return {};
    });
    const heard = vi.fn();
    const stop = gate.onChange(heard);
    await gate.worldMap();
    for (const callback of changed) callback({ path: 'Quests/Eggs.md' });
    expect(heard).not.toHaveBeenCalled();
    for (const callback of changed) callback({ path: 'Quests/Ledger.md' });
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it('hold the pins the GM made readable as signs, without the quests they place and the pins nobody may read', async () => {
    const memory = vaultWithEvents();
    const notes: Record<string, Record<string, unknown>> = { 'Quests/Crown.md': { 'atlas-type': 'quest', campaign: 'one', 'atlas-id': 'a'.repeat(24) } };
    memory.files.set('Quests/Crown.md', '');
    vi.mocked(memory.app.metadataCache.getFileCache).mockImplementation((file) => ({ frontmatter: notes[file.path] }));
    const world = JSON.parse(memory.files.get(path('World'))!) as { state: { objects: { pins: Record<string, Record<string, unknown>> } } };
    const pins = world.state.objects.pins;
    pins['pin-2']!.readable = true;
    // The readable switch wins over the GM's own mark, as at the table.
    pins['pin-6'] = { id: 'pin-6', kind: 'pin', x: 60, y: 70, notePath: 'Notes/Keep.md#Cellar', readable: true, gmOnly: true, icon: 'number', label: '4' };
    pins['pin-7'] = { id: 'pin-7', kind: 'pin', x: 80, y: 90, notePath: 'Quests/Crown.md', readable: true };
    pins['pin-8'] = { id: 'pin-8', kind: 'pin', x: 1, y: 1, notePath: path('Town'), readable: true };
    pins['pin-9'] = { id: 'pin-9', kind: 'pin', x: 2, y: 2, notePath: 'Notes/Plain.md' };
    memory.files.set(path('World'), JSON.stringify(world));

    const read = await worldMapTree(memory.app, 'world', 32);
    expect(read?.tree?.levels[0]?.signs).toEqual([
      { x: 20, y: 20, map: path('World'), pin: 'pin-2', link: 'Notes/Lore.md', icon: 'pin' },
      { x: 60, y: 70, map: path('World'), pin: 'pin-6', link: 'Notes/Keep.md#Cellar', icon: 'number', label: '4' },
    ]);
    expect(read?.tree?.levels[0]?.quests).toEqual([{ x: 80, y: 90, id: 'a'.repeat(24) }]);
    expect(read?.tree?.levels[1]).not.toHaveProperty('signs');
  });

  it('stop at the limit, and a plain map is a world map without entrances', async () => {
    const app = vault();
    expect((await worldMapTree(app, 'world', 1))?.tree?.levels.map((level) => level.key)).toEqual(['world', 'town']);
    expect((await worldMapTree(app, 'region', 32))?.tree).toEqual({ root: 'region', levels: [{ key: 'region', title: 'Region', image: 'atlas-vtt/assets/region.webp', stretch: { x: 1, y: 1 }, entrances: [] }] });
    expect((await worldMapTree(app, 'bare', 32)).tree).toBeNull();
    expect((await worldMapTree(app, 'gone', 32)).tree).toBeNull();
  });

  it('may be others once one of their scenes is saved, and not for any other file', async () => {
    const { app, emit } = vaultWithEvents();
    const play = CampaignPlay.forApp(app);
    const campaigns = memoryCampaigns([{ id: 'one', name: 'one', createdAt: 1, worldMap: 'world' }]);
    play.play('one');
    const gate = campaignWorldMapGate(app, () => play, () => campaigns);
    const heard = vi.fn();
    const stop = gate.onChange(heard);
    await gate.worldMap();
    emit('modify', { path: path('Secret') });
    expect(heard).not.toHaveBeenCalled();
    emit('modify', { path: path('Town') });
    emit('rename', { path: `${SCENES}/Town 2.atlasmap` }, path('House'));
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    emit('modify', { path: path('Town') });
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

const IMAGE = { image: { hash: 'a'.repeat(64), size: 10, mime: 'image/webp', id: 'e'.repeat(64) }, width: 1000, height: 1000 };
const fogOn = (level?: string, isErasing = false): Record<string, unknown> => ({ id: 'fog-1', kind: 'fog', type: 'rectangle', timestamp: 1, isErasing, x: 0, y: 0, width: 500, height: 500, ...(level !== undefined && { level }) });

describe('the entrances players are shown on the world map', () => {
  it('bear the name the GM gave the pin, shown on the map or not, else the name of the scene it opens', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'World', (scene) => { scene.state.objects.pins['pin-0']!.name = '  The Old Gate '; });
    const tree = (await worldMapTree(memory.app, 'world', 32))!.tree;
    const ids = new Map(tree.levels.map((level, index) => [level.key, String(index).repeat(24)]));
    const file = worldMapOf(tree, ids, { image: () => IMAGE });
    expect(file?.map.entrances?.map((entrance) => entrance.title)).toEqual(['The Old Gate', 'Town']);
    expect(file?.map.maps?.map((map) => map.title)).toEqual(['Town', 'House']);
  });
});

const TOWN_FLOORS = [
  { id: 'street', name: 'Street', elevation: { bottom: 0, top: 10 }, background: `${ART}/town.webp` },
  { id: 'vault', name: 'Secret Vault', elevation: { bottom: 10, top: 20 }, background: 'Elsewhere/vault.webp' },
];

describe('the floors players may switch between', () => {
  /** The town with a cellar under its street and roofs over it, each with a map, and `objects` on them. */
  const town = (change: (scene: SceneJson) => void, sceneLevel?: string) => {
    const memory = vaultWithEvents();
    if (sceneLevel !== undefined) editScene(memory, 'World', (scene) => { scene.state.objects.pins['pin-0']!.sceneLevel = sceneLevel; });
    editScene(memory, 'Town', (scene) => {
      scene.version = 5;
      scene.state.levels = [
        { id: 'street', name: 'Street', elevation: { bottom: 0, top: 10 }, background: `${ART}/town.webp` },
        { id: 'cellar', name: 'Cellar', elevation: { bottom: -10, top: 0 }, background: 'Elsewhere/cellar.webp' },
        { id: 'roofs', name: 'Roofs', elevation: { bottom: 10, top: 20 }, background: 'Elsewhere/roofs.webp' },
      ];
      change(scene);
    });
    return worldMapTree(memory.app, 'world', 32);
  };

  const token = (more: object): Record<string, unknown> => ({ hero: { id: 'hero', kind: 'character', name: 'Hero', x: 1, y: 1, level: 'cellar', ...more } });
  const access = (tree: WorldMapTree | null): Record<string, string | undefined> => Object.fromEntries((tree?.levels ?? []).flatMap((level) => (level.floor === undefined ? [] : [[level.key, level.floor.access]])));
  const switched = (switches: Record<string, boolean>) => (scene: SceneJson): void => {
    for (const level of scene.state.levels as { id: string; onPlayersMap?: boolean }[]) if (level.id in switches) level.onPlayersMap = switches[level.id]!;
  };

  it('wait for the GM or a visit: neither fog on one, erased or not, nor sight in the scene opens it', async () => {
    // The one floor there is the one the world map's pin leads into; the others are none of the players' maps.
    const untouched = { town: 'explored' };
    expect(access((await town(() => undefined)).tree)).toEqual(untouched);
    expect(access((await town((scene) => { scene.state.objects.fog = { 'fog-1': fogOn('roofs'), 'fog-2': { ...fogOn('cellar', true), id: 'fog-2' } }; })).tree)).toEqual(untouched);
    expect(access((await town((scene) => {
      Object.assign(scene.state.objects, { tokens: token({ vision: { enabled: true } }) });
      scene.state.lighting = { enabled: true, ambient: 0 };
    })).tree)).toEqual(untouched);
  });

  it('open to all where a token of the party stands, and never by one the GM hides or a creature', async () => {
    const withTokens = (more: object) => town((scene) => void Object.assign(scene.state.objects, { tokens: token(more) }));
    expect(access((await withTokens({ side: 'players' })).tree)['town#cellar']).toBe('open');
    expect(access((await withTokens({ side: 'players', isHidden: true })).tree)['town#cellar']).toBeUndefined();
    expect(access((await withTokens({})).tree)['town#cellar']).toBeUndefined();
  });

  it('follow the GM\'s own switch either way, over a visit too, and go by the scene\'s name, never the floor\'s', async () => {
    const read = await town((scene) => {
      Object.assign(scene.state.objects, { tokens: token({ side: 'players' }) });
      switched({ cellar: false, roofs: true })(scene);
    });
    expect(read.tree?.levels.map((level) => [level.key, level.title, level.floor?.access])).toEqual([
      ['world', 'World', undefined], ['town', 'Town', 'explored'], ['house', 'House', undefined], ['town#roofs', 'Town', 'open'],
    ]);
  });

  it('are never landed on once switched off: a pin opens the lowest open one instead, or nothing', async () => {
    /** Where the pin at (100, 50) leads, which names `sceneLevel`; another pin of the world map leads into the town without naming a floor. */
    const landing = async (change: (scene: SceneJson) => void, sceneLevel?: string): Promise<string | undefined> =>
      (await town(change, sceneLevel)).tree!.levels[0]!.entrances.find(({ x, y }) => x === 100 && y === 50)?.to;
    expect(await landing(switched({ street: false, roofs: true }))).toBe('town#roofs');
    expect(await landing(switched({ street: false }))).toBeUndefined();
    // A pin that names a floor is the GM's word on it.
    expect(await landing(() => undefined, 'cellar')).toBe('town#cellar');
    // Shut, it leads to one open to all, never to another the GM left unset.
    expect(await landing(switched({ cellar: false }), 'cellar')).toBeUndefined();
    expect(await landing(switched({ cellar: false, roofs: true }), 'cellar')).toBe('town#roofs');
    // The same for a floor without a map to show.
    const bare = (scene: SceneJson): void => { scene.state.levels = (scene.state.levels as object[]).map((level) => ('id' in level && level.id === 'cellar' ? { ...level, background: null } : level)); };
    expect(await landing(bare, 'cellar')).toBeUndefined();
  });

  it('switched off hide a world map\'s own first floor too', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'Town', (scene) => { scene.version = 5; scene.state.levels = [{ ...TOWN_FLOORS[0]!, onPlayersMap: false }, { ...TOWN_FLOORS[1]!, onPlayersMap: true }]; });
    const read = await worldMapTree(memory.app, 'town', 32, undefined, undefined, ['world', 'town']);
    expect(read.tree?.root).toBe('town#vault');
    expect(read.tree?.worlds).toEqual(['world', 'town#vault']);
  });
});

describe('a pin the GM keeps locked', () => {
  it('shows where it stands, with its name only where the map shows one, and nothing behind it is read', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'World', (scene) => {
      Object.assign(scene.state.objects.pins['pin-0']!, { locked: true, name: 'The sealed gate' });
      Object.assign(scene.state.objects.pins['pin-3']!, { locked: true, showName: true, name: 'Sunken door' });
    });
    const read = await worldMapTree(memory.app, 'world', 32);
    expect(read.tree?.levels.map((level) => level.key)).toEqual(['world']);
    expect(read.tree?.levels[0]?.entrances).toEqual([]);
    expect(read.tree?.levels[0]?.locks).toEqual([{ x: 100, y: 50, icon: 'castle' }, { x: 30, y: 30, icon: 'number', label: '3', shownName: 'Sunken door' }]);
    expect(read.scenePaths).toEqual([path('World')]);
  });
});

describe('a campaign with several world maps', () => {
  it('holds each with what its pins lead to, in the GM\'s order, and the first with artwork stands for one without', async () => {
    const app = vault();
    const read = await worldMapTree(app, 'world', 32, undefined, undefined, ['region', 'world', 'house']);
    expect(read.tree?.root).toBe('world');
    expect(read.tree?.worlds).toEqual(['region', 'world', 'house']);
    expect(read.tree?.levels.map((level) => level.key)).toEqual(['world', 'region', 'house', 'town']);
    const without = await worldMapTree(app, 'bare', 32, undefined, undefined, ['bare', 'region']);
    expect(without.tree).toMatchObject({ root: 'region', levels: [{ key: 'region' }] });
    expect(without.tree?.worlds).toBeUndefined();
  });
});

describe('the floor a world map pin leads into', () => {
  it('is the first where the pin names none, whichever floor the GM last looked at', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'Town', (scene) => { scene.version = 5; scene.state.viewedLevel = 'vault'; scene.state.levels = TOWN_FLOORS; });
    let read = await worldMapTree(memory.app, 'world', 32);
    expect(read?.tree?.levels.map((level) => [level.key, level.title])).toEqual([['world', 'World'], ['town', 'Town'], ['house', 'House']]);

    // The GM looking at a fogged floor above hides nothing of the open first floor.
    editScene(memory, 'Town', (scene) => { scene.state.objects.fog['fog-1'] = fogOn('vault'); });
    read = await worldMapTree(memory.app, 'world', 32);
    expect(read?.tree?.levels[0]?.entrances.map((entrance) => entrance.to)).toEqual(['town', 'town']);
  });

  it('is the world map itself for a pin back to it that names no floor, whatever floor the GM last looked at, and the floor a pin names', async () => {
    const memory = vaultWithEvents();
    editScene(memory, 'World', (scene) => {
      scene.version = 5;
      scene.state.viewedLevel = 'underdark';
      scene.state.levels = [
        { id: 'surface', name: 'Surface', elevation: { bottom: 0, top: 10 }, background: `${ART}/world.webp` },
        { id: 'underdark', name: 'Underdark', elevation: { bottom: -10, top: 0 }, background: 'Elsewhere/underdark.webp' },
      ];
    });
    editScene(memory, 'House', (scene) => { scene.state.objects.pins['pin-1'] = { id: 'pin-1', kind: 'pin', x: 3, y: 4, notePath: path('World'), sceneLevel: 'underdark' }; });
    let read = await worldMapTree(memory.app, 'world', 32);
    expect(read?.tree?.levels.find((level) => level.key === 'town')?.entrances).toContainEqual({ x: 7, y: 8, to: 'world', icon: 'pin' });
    expect(read?.tree?.levels.find((level) => level.key === 'house')?.entrances).toContainEqual({ x: 3, y: 4, to: 'world#underdark', icon: 'pin' });
    expect(read?.tree?.levels.map((level) => level.key)).toEqual(['world', 'town', 'house', 'world#underdark']);

    // Fog on the floor below covers that floor's map alone: the world map itself stays open, and a pin back still leads to it.
    editScene(memory, 'World', (scene) => { scene.state.objects.fog['fog-1'] = fogOn('underdark'); });
    read = await worldMapTree(memory.app, 'world', 32);
    expect(read?.tree?.levels.find((level) => level.key === 'town')?.entrances).toContainEqual({ x: 7, y: 8, to: 'world', icon: 'pin' });
    expect(read?.tree?.levels.map((level) => [level.key, level.veil !== undefined])).toEqual([['world', false], ['town', false], ['house', false], ['world#underdark', true]]);
  });
});
