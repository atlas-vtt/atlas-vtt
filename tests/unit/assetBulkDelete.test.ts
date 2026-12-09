import { TFile } from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { findTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { findTokenDeleteImpact } from '../../src/app/packages/components/asset-manager/utils/tokenDeleteImpact';
import type { MapAsset as CardMapAsset } from '../../src/app/packages/components/asset-manager/types';
import { trashVaultItems } from '../../src/app/utils/trashVaultItem';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const METADATA_SUFFIX = 'assets-metadata.json';

beforeEach(() => {
  AssetService.resetInstance();
});

describe('AssetService.deleteAssets', () => {
  it('deletes multiple tokens, updates encounters, and removes emptied encounters in one metadata save', async () => {
    const vault = createInMemoryApp({
      files: {
        'atlas-vtt/assets/goblin.webp': 'GOBLIN',
        'atlas-vtt/assets/orc.webp': 'ORC',
        'atlas-vtt/assets/wolf.webp': 'WOLF',
        'atlas-vtt/assets/shared.webp': 'SHARED',
        'atlas-vtt/assets/both.webp': 'BOTH',
      },
    });
    const service = AssetService.getInstance(vault.app);
    await service.initialize();
    const collection = AssetService.defaultCollectionId();

    const goblin = await service.addTokenAsset({ name: 'Goblin', imagePath: 'atlas-vtt/assets/goblin.webp', collection, tags: [] });
    const orc = await service.addTokenAsset({ name: 'Orc', imagePath: 'atlas-vtt/assets/orc.webp', collection, tags: [] });
    const wolf = await service.addTokenAsset({ name: 'Wolf', imagePath: 'atlas-vtt/assets/wolf.webp', collection, tags: [] });
    const sharedDeleted = await service.addTokenAsset({ name: 'Shared A', imagePath: 'atlas-vtt/assets/shared.webp', collection, tags: [] });
    await service.addTokenAsset({ name: 'Shared B', imagePath: 'atlas-vtt/assets/shared.webp', collection, tags: [] });
    const bothA = await service.addTokenAsset({ name: 'Both A', imagePath: 'atlas-vtt/assets/both.webp', collection, tags: [] });
    const bothB = await service.addTokenAsset({ name: 'Both B', imagePath: 'atlas-vtt/assets/both.webp', collection, tags: [] });

    const ref = (t: typeof goblin) => ({ id: t.id, name: t.name, imagePath: t.imagePath, size: 1 });
    const emptied = await service.createEncounter({ name: 'Emptied', collection, tags: [], tokens: [ref(goblin), ref(orc)], data: {} });
    const partial = await service.createEncounter({ name: 'Partial', collection, tags: [], tokens: [ref(goblin), ref(wolf)], data: {} });
    const alreadyEmpty = await service.createEncounter({ name: 'Empty', collection, tags: [], tokens: [], data: {} });

    const writeSpy = vi.mocked(vault.app.vault.adapter.write);
    writeSpy.mockClear();

    await service.deleteAssets([goblin.id, orc.id, sharedDeleted.id, bothA.id, bothB.id]);

    const metadataWrites = writeSpy.mock.calls.filter(([path]) => path.endsWith(METADATA_SUFFIX));
    expect(metadataWrites).toHaveLength(1);

    expect(await service.getAssetById(goblin.id)).toBeNull();
    expect(await service.getAssetById(orc.id)).toBeNull();
    expect(await service.getAssetById(sharedDeleted.id)).toBeNull();
    expect(await service.getAssetById(bothA.id)).toBeNull();
    expect(await service.getAssetById(bothB.id)).toBeNull();
    expect(await service.getAssetById(emptied.id)).toBeNull();
    expect(await service.getAssetById(alreadyEmpty.id)).not.toBeNull();

    const remainingPartial = await service.getAssetById(partial.id);
    expect(remainingPartial?.type === 'encounter' && remainingPartial.tokens.map((t) => t.id)).toEqual([wolf.id]);

    expect(vault.files.has('atlas-vtt/assets/goblin.webp')).toBe(false);
    expect(vault.files.has('atlas-vtt/assets/orc.webp')).toBe(false);
    expect(vault.files.has('atlas-vtt/assets/both.webp')).toBe(false);
    expect(vault.files.has('atlas-vtt/assets/shared.webp')).toBe(true);
    expect(vault.files.has('atlas-vtt/assets/wolf.webp')).toBe(true);
    expect(vault.files.has(`atlas-vtt/collections/${collection}/encounters/${emptied.id}.json`)).toBe(false);
  });

  it('scans scenes once across a batch of deleted maps', async () => {
    const usedImg = 'atlas-vtt/assets/used.webp';
    const unusedA = 'atlas-vtt/assets/unused-a.webp';
    const unusedB = 'atlas-vtt/assets/unused-b.webp';
    const sceneMapPath = 'atlas-vtt/collections/default/scenes/Hall.atlasmap';
    const sceneJson = JSON.stringify({
      version: 4,
      state: {
        schema: 'atlas-vtt',
        version: 4,
        background: usedImg,
        grid: null,
        camera: { x: 0, y: 0, scale: 1 },
        objects: { tokens: {}, pins: {}, fog: {}, texts: {}, drawings: {}, walls: {}, lights: {} },
      },
    });
    const vault = createInMemoryApp({
      files: {
        [usedImg]: 'USED',
        [unusedA]: 'A',
        [unusedB]: 'B',
      },
    });
    const service = AssetService.getInstance(vault.app);
    await service.initialize();
    const collection = AssetService.defaultCollectionId();

    await vault.app.vault.create(sceneMapPath, sceneJson);
    await service.addAsset({ type: 'scene', name: 'Hall', collection, tags: [], data: { mapPath: sceneMapPath } });
    const mapUsed = await service.addAsset({ type: 'map', name: 'Used', collection, tags: [], mapFilePath: usedImg });
    const mapA = await service.addAsset({ type: 'map', name: 'A', collection, tags: [], mapFilePath: unusedA });
    const mapB = await service.addAsset({ type: 'map', name: 'B', collection, tags: [], mapFilePath: unusedB });

    const readSpy = vi.mocked(vault.app.vault.read);
    readSpy.mockClear();

    await service.deleteAssets([mapUsed.id, mapA.id, mapB.id]);

    const sceneReads = readSpy.mock.calls.filter(([file]) => (file as TFile).path === sceneMapPath);
    expect(sceneReads).toHaveLength(1);
    expect(vault.files.has(usedImg)).toBe(true);
    expect(vault.files.has(unusedA)).toBe(false);
    expect(vault.files.has(unusedB)).toBe(false);
  });
});

describe('trashVaultItems', () => {
  it('trashes distinct filenames concurrently while serializing duplicate filenames', async () => {
    const vault = createInMemoryApp({
      files: {
        'a/first.webp': '1',
        'a/goblin.webp': '2',
        'b/goblin.webp': '3',
        'a/orc.webp': '4',
        'a/wolf.webp': '5',
      },
    });
    const activeByName = new Map<string, number>();
    let maxSameName = 0;
    let activeTotal = 0;
    let maxTotal = 0;
    const origTrash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
    vault.app.fileManager.trashFile = vi.fn(async (file) => {
      const nameKey = file.name.toLowerCase();
      activeTotal += 1;
      maxTotal = Math.max(maxTotal, activeTotal);
      const next = (activeByName.get(nameKey) ?? 0) + 1;
      activeByName.set(nameKey, next);
      maxSameName = Math.max(maxSameName, next);
      await new Promise((resolve) => setTimeout(resolve, 10));
      try {
        await origTrash(file);
      } finally {
        activeTotal -= 1;
        activeByName.set(nameKey, (activeByName.get(nameKey) ?? 1) - 1);
      }
    });

    const items = ['a/first.webp', 'a/goblin.webp', 'b/goblin.webp', 'a/orc.webp', 'a/wolf.webp']
      .map((path) => vault.app.vault.getFileByPath(path)!)
      .filter(Boolean);

    const errors: string[] = [];
    await trashVaultItems(vault.app, items, (item, error) => {
      if (error) errors.push(item.path);
    });

    expect(errors).toEqual([]);
    expect(maxTotal).toBeGreaterThan(1);
    expect(maxSameName).toBe(1);
    expect(vault.files.size).toBe(0);
  });
});

describe('findTokenDeleteImpact and findTokenPlacements short-circuit', () => {
  it('does not read any map files when deleting non-tokens or empty image paths', async () => {
    const vault = createInMemoryApp({
      files: {
        'Maps/One.atlasmap': JSON.stringify({ version: 4, state: { objects: { tokens: {} } } }),
        'Maps/Two.atlasmap': JSON.stringify({ version: 4, state: { objects: { tokens: {} } } }),
      },
    });
    const service = AssetService.getInstance(vault.app);
    await service.initialize();
    const mapAsset: Asset = await service.addAsset({
      type: 'map',
      name: 'One',
      collection: AssetService.defaultCollectionId(),
      tags: [],
      mapFilePath: 'atlas-vtt/assets/one.webp',
    });
    const card: CardMapAsset = {
      id: mapAsset.id,
      name: mapAsset.name,
      type: 'maps',
      imageUrl: '',
      mapFilePath: 'atlas-vtt/assets/one.webp',
      modifiedAt: 0,
    };

    const cachedReadSpy = vi.mocked(vault.app.vault.cachedRead);
    const readSpy = vi.mocked(vault.app.vault.read);
    cachedReadSpy.mockClear();
    readSpy.mockClear();

    const impact = await findTokenDeleteImpact(vault.app, service, [card]);
    const placements = await findTokenPlacements(vault.app, []);

    expect(impact).toEqual({ groups: [], maps: [], tokenIds: [], imagePaths: [] });
    expect(placements).toEqual([]);
    expect(cachedReadSpy).not.toHaveBeenCalled();
    expect(readSpy).not.toHaveBeenCalled();
  });
});
