import { describe, expect, it } from 'vitest';
import { followSceneSnapshots } from '../../src/app/snapshots/sceneSnapshotFolders';
import { sceneSnapshotFolder } from '../../src/app/snapshots/snapshotPaths';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const ORIGINAL = 'scene-1-cave';
const COPY = `${ORIGINAL}-copy-aaa`;
const OTHER_COPY = `${ORIGINAL}-copy-bbb`;

/** A vault holding one snapshot in the folder named for `owner` in `collection`, and the folders of `collections`. */
function vaultWithSnapshot(collection: string, owner: string, collections: readonly string[]): ReturnType<typeof createInMemoryApp> {
  return createInMemoryApp({
    files: { [`${sceneSnapshotFolder(collection, owner)}/s1.json`]: '{}' },
    folders: ['atlas-vtt/collections', ...collections.map((name) => `atlas-vtt/collections/${name}`)],
  });
}

describe('the snapshot folder named for the scene a copy was made from', () => {
  it.each([
    ['the copy first', [{ id: COPY, collection: 'Fen copy' }, { id: ORIGINAL, collection: 'Hills' }]],
    ['the scene first', [{ id: ORIGINAL, collection: 'Hills' }, { id: COPY, collection: 'Fen copy' }]],
  ])("follows that scene when it was dragged out of the copy's collection, with %s", async (_order, scenes) => {
    const vault = vaultWithSnapshot('Fen copy', ORIGINAL, ['Fen copy', 'Hills']);

    await followSceneSnapshots(vault.app, scenes);

    expect(vault.files.has(`${sceneSnapshotFolder('Hills', ORIGINAL)}/s1.json`)).toBe(true);
    expect(vault.folders.has(sceneSnapshotFolder('Fen copy', COPY))).toBe(false);
  });

  it('is taken by neither of two copies of that scene in one collection', async () => {
    const vault = vaultWithSnapshot('Fen copy 2', ORIGINAL, ['Fen copy 2']);

    await followSceneSnapshots(vault.app, [{ id: COPY, collection: 'Fen copy 2' }, { id: OTHER_COPY, collection: 'Fen copy 2' }]);

    expect(vault.files.has(`${sceneSnapshotFolder('Fen copy 2', ORIGINAL)}/s1.json`)).toBe(true);
    expect(vault.folders.has(sceneSnapshotFolder('Fen copy 2', COPY))).toBe(false);
    expect(vault.folders.has(sceneSnapshotFolder('Fen copy 2', OTHER_COPY))).toBe(false);
  });

  it('is not taken by a copy moved into a collection whose own copy of that scene waits to settle', async () => {
    const vault = vaultWithSnapshot('Fen copy 2', ORIGINAL, ['Fen copy 2']);
    await vault.app.vault.adapter.write(`atlas-vtt/collections/Fen copy 2/scenes/${ORIGINAL}.json`, '{}');

    await followSceneSnapshots(vault.app, [{ id: COPY, collection: 'Fen copy 2' }]);

    expect(vault.files.has(`${sceneSnapshotFolder('Fen copy 2', ORIGINAL)}/s1.json`)).toBe(true);
    expect(vault.folders.has(sceneSnapshotFolder('Fen copy 2', COPY))).toBe(false);
  });
});
