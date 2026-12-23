import { describe, expect, it, vi } from 'vitest';
import { libraryMapsOf } from '../../src/atlas/atlasMaps';
import { assetManagerOf } from '../../src/atlas/atlasViews';

const BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;

describe('libraryMapsOf', () => {
  it('returns null when Atlas lacks libraryMaps or create is not a function', () => {
    expect(libraryMapsOf({})).toBeNull();
    expect(libraryMapsOf({ libraryMaps: {} })).toBeNull();
    expect(libraryMapsOf({ libraryMaps: { create: 'nope' } })).toBeNull();
  });

  it('forwards create calls and validates the returned map and optional scene fields', async () => {
    const create = vi.fn()
      .mockResolvedValueOnce({ id: 'm1', mapFilePath: 'atlas-vtt/assets/cave.webp' })
      .mockResolvedValueOnce({ id: 'm2', mapFilePath: 'atlas-vtt/assets/keep.webp', sceneId: 's2', scenePath: 'atlas-vtt/collections/c1/scenes/Keep.atlasmap' })
      .mockResolvedValueOnce({ id: 123, mapFilePath: 'bad' })
      .mockResolvedValueOnce({ id: 'm3', mapFilePath: 'ok.webp', sceneId: 99 });

    const maps = libraryMapsOf({ libraryMaps: { create } });
    expect(maps).not.toBeNull();

    const plain = await maps!.create({ collectionId: 'c1', name: 'Cave', image: BYTES });
    expect(plain).toEqual({ id: 'm1', mapFilePath: 'atlas-vtt/assets/cave.webp' });

    const withScene = await maps!.create({ collectionId: 'c1', name: 'Keep', image: BYTES, tags: ['Castle'], createScene: true });
    expect(withScene).toEqual({
      id: 'm2',
      mapFilePath: 'atlas-vtt/assets/keep.webp',
      sceneId: 's2',
      scenePath: 'atlas-vtt/collections/c1/scenes/Keep.atlasmap',
    });

    await expect(maps!.create({ collectionId: 'c1', name: 'Bad', image: BYTES })).rejects.toThrow();
    await expect(maps!.create({ collectionId: 'c1', name: 'BadScene', image: BYTES })).rejects.toThrow();
  });

  it('exposes openMaps and openScenes on assetManagerOf', () => {
    const open = vi.fn();
    const close = vi.fn();
    const manager = assetManagerOf({ assetManager: { open, close } });
    manager?.openMaps?.(['m1']);
    manager?.openScenes?.(['s1']);
    expect(open.mock.calls).toEqual([
      ['maps', { ids: ['m1'] }],
      ['scenes', { ids: ['s1'] }],
    ]);
  });
});
