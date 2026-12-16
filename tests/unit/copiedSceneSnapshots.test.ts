// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type SceneAsset } from '../../src/app/services/AssetService';
import { COPY_SETTLE_MS, libraryClock } from '../../src/app/services/library/libraryState';
import { snapshotsOfMap } from '../../src/app/links/atlasLinkAssets';
import { adoptOrphanedSnapshots } from '../../src/app/snapshots/orphanedSnapshots';
import { followSceneSnapshots } from '../../src/app/snapshots/sceneSnapshotFolders';
import { sceneSnapshotFolder } from '../../src/app/snapshots/snapshotPaths';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const FEN = 'atlas-vtt/collections/Fen';
const COPY = 'atlas-vtt/collections/Fen copy';
const BACKGROUND = 'atlas-vtt/assets/cave.webp';
const MAP = JSON.stringify({ version: 4, state: { schema: 'atlas-vtt', version: 4, background: BACKGROUND, objects: { tokens: {} } } });
const snapshot = (id: string): string =>
  JSON.stringify({ format: 1, id, name: `Room ${id}`, createdAt: 1, version: 4, state: { schema: 'atlas-vtt', version: 4, background: BACKGROUND, objects: { tokens: {} } } });

interface Device extends InMemoryApp {
  assets: AssetService;
}

let now = 1_000_000;
const realClock = libraryClock.now;
beforeAll(() => { libraryClock.now = (): number => now; });
afterAll(() => { libraryClock.now = realClock; });
beforeEach(() => AssetService.resetInstance());

/** Fen holds the Cave scene with one snapshot; the file manager copied Fen's folder, snapshots and all, after `beforeCopy`. */
async function copiedFen(beforeCopy: (d: Device, cave: SceneAsset) => Promise<void> = async () => {}): Promise<{ device: Device; cave: SceneAsset }> {
  const vault = createInMemoryApp({ files: {}, folders: ['atlas-vtt/collections'] });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Fen');
  await vault.app.vault.create(`${FEN}/scenes/Cave.atlasmap`, MAP);
  const cave = await assets.addAsset({ type: 'scene', name: 'Cave', collection: 'Fen', tags: [], data: { mapPath: `${FEN}/scenes/Cave.atlasmap` } }) as SceneAsset;
  await vault.app.vault.adapter.write(`${sceneSnapshotFolder('Fen', cave.id)}/s1.json`, snapshot('s1'));
  await beforeCopy({ ...vault, assets }, cave);
  for (const [path, content] of [...vault.files]) {
    if (path.startsWith(`${FEN}/`)) await vault.app.vault.adapter.write(COPY + path.slice(FEN.length), content);
  }
  await assets.reconcileWithVault();
  now += COPY_SETTLE_MS;
  await assets.reconcileWithVault();
  return { device: { ...vault, assets }, cave };
}

/** What the plugin does after each vault check. */
async function followSnapshots(d: Device): Promise<void> {
  const scenes = await d.assets.getAssets(undefined, 'scene') as SceneAsset[];
  await followSceneSnapshots(d.app, scenes);
  await adoptOrphanedSnapshots(d.app, scenes);
}

const snapshotIds = async (d: Device, mapPath: string): Promise<string[]> => (await snapshotsOfMap(d.app, mapPath)).entries.map((entry) => entry.snapshot.id);

describe('the snapshots of a scene in a copied collection folder', () => {
  it('are the copied scene’s while the original collection is still there, and the original keeps its own', async () => {
    const { device: a, cave } = await copiedFen();
    const [copied] = await a.assets.getAssets('Fen copy', 'scene') as SceneAsset[];
    expect(copied!.id).not.toBe(cave.id);

    await followSnapshots(a);

    expect(await snapshotIds(a, `${COPY}/scenes/Cave.atlasmap`)).toEqual(['s1']);
    expect(a.files.has(`${sceneSnapshotFolder('Fen copy', cave.id)}/s1.json`)).toBe(false);
    expect(await snapshotIds(a, `${FEN}/scenes/Cave.atlasmap`)).toEqual(['s1']);
    a.assets.cancelScheduledChecks();
  });

  it('are the copied scene’s once the original collection is deleted', async () => {
    const { device: a } = await copiedFen();
    await a.assets.deleteCollection('Fen');
    await a.assets.reconcileWithVault();

    await followSnapshots(a);

    expect(await snapshotIds(a, `${COPY}/scenes/Cave.atlasmap`)).toEqual(['s1']);
    a.assets.cancelScheduledChecks();
  });

  it('are the copied scene’s while its record file of a newer format stays at the place it was copied to', async () => {
    const { device: a, cave } = await copiedFen(async (d, scene) => {
      const file = `${FEN}/scenes/${scene.id}.json`;
      await d.app.vault.adapter.write(file, d.files.get(file)!.replace('"format": 1', '"format": 2'));
      await d.assets.reconcileWithVault();
    });
    expect(a.files.has(`${COPY}/scenes/${cave.id}.json`)).toBe(true);

    await followSnapshots(a);

    expect(await snapshotIds(a, `${COPY}/scenes/Cave.atlasmap`)).toEqual(['s1']);
    a.assets.cancelScheduledChecks();
  });

  it('are the copied scene’s on another device that got its file before the sync took away the file it was copied from', async () => {
    const { device: a, cave } = await copiedFen();
    const copied = `${COPY}/scenes/${cave.id}.json`;
    const files = Object.fromEntries([...a.files, [copied, a.files.get(`${FEN}/scenes/${cave.id}.json`)!]]);
    a.assets.cancelScheduledChecks();
    AssetService.resetInstance();
    const vault = createInMemoryApp({ files, folders: ['atlas-vtt/collections'] });
    const b: Device = { ...vault, assets: AssetService.getInstance(vault.app) };
    await b.assets.initialize();
    await b.assets.reconcileWithVault();

    await followSnapshots(b);

    expect(await snapshotIds(b, `${COPY}/scenes/Cave.atlasmap`)).toEqual(['s1']);
    b.assets.cancelScheduledChecks();
  });

  it('are the copied scene’s while a damaged file lies at the place its record file was copied to', async () => {
    const { device: a, cave } = await copiedFen();
    await a.app.vault.adapter.write(`${COPY}/scenes/${cave.id}.json`, '{ damaged');
    await a.assets.reconcileWithVault();

    await followSnapshots(a);

    expect(await snapshotIds(a, `${COPY}/scenes/Cave.atlasmap`)).toEqual(['s1']);
    a.assets.cancelScheduledChecks();
  });
});
