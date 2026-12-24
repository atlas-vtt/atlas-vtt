import { vi } from 'vitest';
import type { App } from 'obsidian';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

export const SCENES = 'atlas-vtt/collections/dungeon/scenes';
export const ART = 'atlas-vtt/collections/dungeon/art';
export const path = (name: string): string => `${SCENES}/${name}.atlasmap`;

export interface Pin {
  readonly x: number;
  readonly y: number;
  readonly notePath: string;
  readonly gmOnly?: boolean;
  readonly sceneLevel?: string;
  readonly icon?: string;
  readonly label?: string;
}

const sceneFile = (background: string | null, pins: readonly Pin[] = [], grid: object | null = null): string => JSON.stringify({
  version: 4,
  state: { schema: 'atlas-vtt', version: 4, background, grid, objects: { tokens: {}, fog: {}, pins: Object.fromEntries(pins.map((pin, index) => [`pin-${index}`, { id: `pin-${index}`, kind: 'pin', ...pin }])) } },
});

const scene = (id: string, name: string): Asset => ({ id, type: 'scene', name, collection: 'dungeon', tags: [], data: { mapPath: path(name) } }) as unknown as Asset;
const ASSETS = [
  scene('world', 'World'), scene('town', 'Town'), scene('house', 'House'), scene('secret', 'Secret'), scene('bare', 'Bare'),
  { id: 'region', type: 'map', name: 'Region', collection: 'dungeon', tags: [], mapFilePath: 'atlas-vtt/assets/region.webp' } as unknown as Asset,
];

export function vault(): App {
  return vaultWithEvents().app;
}

export function vaultWithEvents(): InMemoryApp {
  const memory = createInMemoryApp({ files: {
    [`${ART}/world.webp`]: 'IMG', [`${ART}/town.webp`]: 'IMG', [`${ART}/house.webp`]: 'IMG', [`${ART}/secret.webp`]: 'IMG', 'atlas-vtt/assets/region.webp': 'IMG',
    [path('World')]: sceneFile(`${ART}/world.webp`, [
      { x: 100, y: 50, notePath: path('Town'), icon: 'castle' },
      { x: 10, y: 10, notePath: path('Secret'), gmOnly: true },
      { x: 20, y: 20, notePath: 'Notes/Lore.md' },
      // A link made into another collection before such links were refused opens the scene at the same place in this one.
      { x: 30, y: 30, notePath: 'atlas-vtt/collections/other/scenes/Town.atlasmap#Night', icon: 'number', label: '3' },
      { x: 40, y: 40, notePath: path('Gone') },
      { x: 50, y: 50, notePath: path('World') },
    ], { type: 'square', size: 70, offsetX: 0, offsetY: 0, mapStretch: { x: 1.2, y: 1 } }),
    [path('Town')]: sceneFile(`${ART}/town.webp`, [{ x: 5, y: 6, notePath: path('House') }, { x: 7, y: 8, notePath: path('World') }]),
    [path('House')]: sceneFile(`${ART}/house.webp`, [{ x: 1, y: 2, notePath: path('Bare') }]),
    [path('Secret')]: sceneFile(`${ART}/secret.webp`),
    [path('Bare')]: sceneFile(null),
  } });
  const index: Record<string, Asset> = Object.fromEntries(ASSETS.map((asset) => [asset.id, asset]));
  vi.spyOn(AssetService, 'getInstance').mockReturnValue({
    getAssetById: async (id: string) => index[id] || null,
    getCollectionForMap: () => null,
    getAssets: async (_collection: string | undefined, type: string) => ASSETS.filter((asset) => asset.type === type),
  } as unknown as AssetService);
  return memory;
}

export type SceneJson = { version: number; state: Record<string, unknown> & { objects: { fog: Record<string, unknown>; pins: Record<string, Record<string, unknown>> } } };

/** Changes the saved state of scene `name` as Atlas would have written it. */
export function editScene(memory: InMemoryApp, name: string, change: (scene: SceneJson) => void): void {
  const scene = JSON.parse(memory.files.get(path(name))!) as SceneJson;
  change(scene);
  memory.files.set(path(name), JSON.stringify(scene));
}
