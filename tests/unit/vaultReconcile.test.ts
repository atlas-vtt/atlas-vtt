// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService, type SceneAsset } from '../../src/app/services/AssetService';
import { FileReferenceService } from '../../src/app/services/FileReferenceService';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';
import { tabs } from '../../src/app/packages/components/asset-manager/types';
import { SNAPSHOTS_FOLDER } from '../../src/app/snapshots/snapshotPaths';
import { LOOT_HISTORY_FOLDER } from '../../src/app/loot/lootHistoryPaths';
import { isClaimable } from '../../src/app/services/vault-sync/reservedPaths';
import { COPY_SETTLE_MS, libraryClock } from '../../src/app/services/library/libraryState';

const camp = 'atlas-vtt/collections/Winter Camp';
const keep = 'atlas-vtt/collections/Frozen Keep';
const MAP = JSON.stringify({ version: 3, state: { objects: { tokens: {}, pins: {} } } });

interface Setup extends InMemoryApp {
  service: AssetService;
  sceneId: string;
  tokenId: string;
  encounterId: string;
}

/** A vault with a collection holding a scene (map and JSON), token art and an encounter. */
async function setup(): Promise<Setup> {
  const vault = createInMemoryApp();
  const service = AssetService.getInstance(vault.app);
  await service.initialize();
  await service.createCollection('Winter Camp');
  await service.updateCollectionSettings('Winter Camp', { conditions: [{ id: 'cold', name: 'Cold', color: '#00f' }] });
  await vault.app.vault.create(`${camp}/scenes/Cave.atlasmap`, MAP);
  await vault.app.vault.create(`${camp}/tokens/goblin_1790000000000_abcdef.webp`, 'IMG');
  const token = await service.addTokenAsset({ name: 'Goblin', imagePath: `${camp}/tokens/goblin_1790000000000_abcdef.webp`, collection: 'Winter Camp', tags: [] });
  const scene = await service.addAsset({ type: 'scene', name: 'Cave', collection: 'Winter Camp', tags: ['dark'], data: { mapPath: `${camp}/scenes/Cave.atlasmap` } });
  const encounter = await service.addAsset({ type: 'encounter', name: 'Ambush', collection: 'Winter Camp', tags: [], tokens: [], data: { tokens: [] } });
  return { ...vault, service, sceneId: scene.id, tokenId: token.id, encounterId: encounter.id };
}

/** Moves a file or folder the way a file manager does: no rename event reaches Atlas. */
async function moveOutside(vault: InMemoryApp, from: string, to: string): Promise<void> {
  await vault.app.vault.adapter.rename(from, to);
}

beforeEach(() => { AssetService.resetInstance(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('collection folders changed outside Atlas', () => {
  it('keeps a collection whose folder was renamed in the file manager', async () => {
    const vault = await setup();
    const { uid } = (await vault.service.getCollection('Winter Camp'))!;

    await moveOutside(vault, camp, keep);
    const result = await vault.service.reconcileWithVault(new Set([camp]));

    expect(result.folderMoves).toEqual([{ from: camp, to: keep }]);
    expect(await vault.service.getCollection('Winter Camp')).toBeNull();
    const collection = await vault.service.getCollection('Frozen Keep');
    expect(collection).toMatchObject({ uid, name: 'Frozen Keep', settings: { conditions: [{ id: 'cold' }] } });
    const scene = (await vault.service.getAssetById(vault.sceneId)) as SceneAsset;
    expect(scene).toMatchObject({ collection: 'Frozen Keep', tags: ['dark'], data: { mapPath: `${keep}/scenes/Cave.atlasmap` } });
    expect(await vault.service.getAssetById(vault.tokenId)).toMatchObject({ collection: 'Frozen Keep', imagePath: `${keep}/tokens/goblin_1790000000000_abcdef.webp` });
    expect(await vault.service.getAssetById(vault.encounterId)).toMatchObject({ collection: 'Frozen Keep' });
  });

  it('keeps an empty collection whose folder was renamed', async () => {
    const { app } = createInMemoryApp();
    const service = AssetService.getInstance(app);
    await service.initialize();
    const { uid } = await service.createCollection('Winter Camp');

    await app.vault.adapter.rename(camp, keep);
    await service.reconcileWithVault();

    expect((await service.getCollections()).map((c) => [c.id, c.uid === uid])).toEqual([['Default', false], ['Frozen Keep', true]]);
  });

  it('keeps the default collection\'s settings when its folder was renamed while Obsidian was closed', async () => {
    const vault = createInMemoryApp({ files: { 'atlas-vtt/collections/Default/scenes/Cave.atlasmap': MAP } });
    let service = AssetService.getInstance(vault.app);
    await service.initialize();
    const { uid } = (await service.getCollection('Default'))!;
    await moveOutside(vault, 'atlas-vtt/collections/Default', keep);

    AssetService.resetInstance();
    service = AssetService.getInstance(vault.app);
    await service.initialize();

    expect(await service.getCollection('Frozen Keep')).toMatchObject({ uid });
    expect((await service.getAssets('Frozen Keep', 'scene')).map((scene) => scene.name)).toEqual(['Cave']);
    expect((await service.getCollection('Default'))?.uid).not.toBe(uid);
    expect(await service.getAssets('Default')).toEqual([]);
  });

  it('takes in a collection folder added from outside with its files', async () => {
    const vault = await setup();
    vault.files.set(`${keep}/scenes/Hall.atlasmap`, MAP);
    vault.files.set(`${keep}/tokens/orc.webp`, 'IMG');
    vault.folders.add(keep);

    await vault.service.reconcileWithVault();

    expect(await vault.service.getCollection('Frozen Keep')).toMatchObject({ name: 'Frozen Keep' });
    expect((await vault.service.getAssets('Frozen Keep')).map((asset) => [asset.type, asset.name]).sort()).toEqual([['scene', 'Hall'], ['token', 'Orc']]);
  });

  it('gives a copied collection folder its own records', async () => {
    const vault = await setup();
    for (const [path, content] of [...vault.files]) {
      if (path.startsWith(`${camp}/`)) vault.files.set(keep + path.slice(camp.length), content);
    }
    vault.folders.add(keep);

    await vault.service.reconcileWithVault();
    // A copy waits until it has stood beside its original, then comes in whole: nothing of it is adopted meanwhile.
    expect(await vault.service.getAssets('Frozen Keep')).toEqual([]);
    vi.spyOn(libraryClock, 'now').mockReturnValue(Date.now() + COPY_SETTLE_MS);
    await vault.service.reconcileWithVault();

    const [copy] = await vault.service.getAssets('Frozen Keep', 'scene');
    expect(copy!.id).not.toBe(vault.sceneId);
    // Its JSON is named for the copy, as a copied token's record file is, and the file the copy came in goes.
    expect(copy).toMatchObject({ name: 'Cave', tags: ['dark'], filePath: `${keep}/scenes/${copy!.id}.json`, data: { mapPath: `${keep}/scenes/Cave.atlasmap` } });
    expect(vault.files.has(copy!.filePath!)).toBe(true);
    expect(vault.files.has(`${keep}/scenes/${vault.sceneId}.json`)).toBe(false);
    expect(await vault.service.getAssetById(vault.sceneId)).toMatchObject({ collection: 'Winter Camp', data: { mapPath: `${camp}/scenes/Cave.atlasmap` } });
    expect((await vault.service.getAssets('Frozen Keep', 'encounter')).map((encounter) => encounter.name)).toEqual(['Ambush']);
    expect((await vault.service.getAssets('Frozen Keep', 'token')).map((token) => token.name)).toEqual(['Goblin']);
  });
});

describe('scenes changed outside Atlas', () => {
  it('moves a scene whose map was moved to another collection, with its JSON', async () => {
    const vault = await setup();
    await vault.service.createCollection('Frozen Keep');
    const jsonBefore = `${camp}/scenes/${vault.sceneId}.json`;
    expect(vault.files.has(jsonBefore)).toBe(true);

    await moveOutside(vault, `${camp}/scenes/Cave.atlasmap`, `${keep}/scenes/Cave.atlasmap`);
    const result = await vault.service.reconcileWithVault();

    expect(result.fileMoves).toEqual([{ from: `${camp}/scenes/Cave.atlasmap`, to: `${keep}/scenes/Cave.atlasmap` }]);
    expect(await vault.service.getAssetById(vault.sceneId)).toMatchObject({
      collection: 'Frozen Keep',
      filePath: `${keep}/scenes/${vault.sceneId}.json`,
      data: { mapPath: `${keep}/scenes/Cave.atlasmap` },
    });
    expect(vault.files.has(jsonBefore)).toBe(false);
    expect(vault.files.has(`${keep}/scenes/${vault.sceneId}.json`)).toBe(true);
    expect(await vault.service.getAssets('Frozen Keep', 'scene')).toHaveLength(1);
  });

  it('moves a scene whose map was moved to another collection in Obsidian', async () => {
    const vault = await setup();
    await vault.service.createCollection('Frozen Keep');

    await vault.app.fileManager.renameFile(vault.app.vault.getFileByPath(`${camp}/scenes/Cave.atlasmap`)!, `${keep}/scenes/Cave.atlasmap`);
    await new FileReferenceService(vault.app).handleFileRenamed(`${camp}/scenes/Cave.atlasmap`, `${keep}/scenes/Cave.atlasmap`);
    await vault.service.reconcileWithVault();

    expect(await vault.service.getAssetById(vault.sceneId)).toMatchObject({ collection: 'Frozen Keep', data: { mapPath: `${keep}/scenes/Cave.atlasmap` } });
    expect(vault.files.has(`${keep}/scenes/${vault.sceneId}.json`)).toBe(true);
  });

  it('keeps a scene whose map was deleted until its record file goes, since another device may only have renamed the map', async () => {
    const vault = await setup();
    const json = `${camp}/scenes/${vault.sceneId}.json`;
    vault.files.delete(`${camp}/scenes/Cave.atlasmap`);

    await vault.service.reconcileWithVault(new Set([`${camp}/scenes/Cave.atlasmap`]));
    expect(await vault.service.getAssetById(vault.sceneId)).not.toBeNull();
    expect(vault.files.has(json)).toBe(true);

    vault.files.delete(json);
    await vault.service.reconcileWithVault(new Set([json]));
    expect(await vault.service.getAssetById(vault.sceneId)).toBeNull();
  });

  it('adds a scene for a map file copied into a collection', async () => {
    const vault = await setup();
    vault.files.set(`${camp}/scenes/Dungeon/Crypt.atlasmap`, MAP);

    await vault.service.reconcileWithVault();

    expect((await vault.service.getAssets('Winter Camp', 'scene')).map((scene) => scene.name).sort()).toEqual(['Cave', 'Crypt']);
  });
});

describe('other assets changed outside Atlas', () => {
  it('follows token art moved outside Atlas, keeping the token', async () => {
    const vault = await setup();
    await moveOutside(vault, `${camp}/tokens/goblin_1790000000000_abcdef.webp`, `${camp}/tokens/Goblins/goblin_1790000000000_abcdef.webp`);

    const result = await vault.service.reconcileWithVault();

    expect(result.fileMoves).toEqual([{ from: `${camp}/tokens/goblin_1790000000000_abcdef.webp`, to: `${camp}/tokens/Goblins/goblin_1790000000000_abcdef.webp` }]);
    expect(await vault.service.getAssets('Winter Camp', 'token')).toEqual([
      expect.objectContaining({ id: vault.tokenId, imagePath: `${camp}/tokens/Goblins/goblin_1790000000000_abcdef.webp` }),
    ]);
  });

  it('drops an encounter whose record file is gone, never writes it back, and takes it in again when the file returns', async () => {
    const vault = await setup();
    const json = `${camp}/encounters/${vault.encounterId}.json`;
    const content = vault.files.get(json)!;
    vault.files.delete(json);

    await vault.service.reconcileWithVault();
    expect(await vault.service.getAssetById(vault.encounterId)).toBeNull();
    expect(vault.files.has(json)).toBe(false);

    // A sync tool or a storage provider that evicted the file brings it back.
    await vault.app.vault.create(json, content);
    await vault.service.reconcileWithVault();
    expect(await vault.service.getAssetById(vault.encounterId)).toMatchObject({ name: 'Ambush', collection: 'Winter Camp' });
  });

  it('moves an encounter whose file was moved to another collection', async () => {
    const vault = await setup();
    await vault.service.createCollection('Frozen Keep');
    await moveOutside(vault, `${camp}/encounters/${vault.encounterId}.json`, `${keep}/encounters/${vault.encounterId}.json`);

    await vault.service.reconcileWithVault();

    expect(await vault.service.getAssetById(vault.encounterId)).toMatchObject({ collection: 'Frozen Keep', filePath: `${keep}/encounters/${vault.encounterId}.json` });
  });

  it('changes nothing when the vault matches the index', async () => {
    const vault = await setup();
    await vault.service.reconcileWithVault();
    const saved = vault.files.get('atlas-vtt/.atlas-data/assets-metadata.json');

    const result = await vault.service.reconcileWithVault();

    expect(result.changed).toBe(false);
    expect(vault.files.get('atlas-vtt/.atlas-data/assets-metadata.json')).toBe(saved);
  });
});

describe('an incomplete vault listing', () => {
  it('removes nothing while the collections folder is not listed', async () => {
    const vault = await setup();
    const listed = vault.app.vault.getFolderByPath;
    vault.app.vault.getFolderByPath = (path: string) => (path === 'atlas-vtt/collections' ? null : listed(path));

    await vault.service.reconcileWithVault();

    expect((await vault.service.getCollections()).map((c) => c.id).sort()).toEqual(['Default', 'Winter Camp']);
    expect(await vault.service.getAssetById(vault.sceneId)).not.toBeNull();
  });
});

describe('Atlas\' own folders at a collection\'s root', () => {
  it('lie outside every tab folder, so the asset manager never lists them', () => {
    for (const folder of [SNAPSHOTS_FOLDER, LOOT_HISTORY_FOLDER]) expect(tabs).not.toContain(folder);
  });

  it('never takes snapshots or loot history for assets, nor relinks a record to them', async () => {
    const vault = await setup();
    const scene = (await vault.service.getAssetById(vault.sceneId)) as SceneAsset;
    const sidecar = scene.filePath ?? `${camp}/scenes/${vault.sceneId}.json`;
    const before = new Set((await vault.service.getAssets()).map((asset) => asset.id));
    // Files there may look like records or token art, even by name.
    await vault.app.vault.create(`${camp}/snapshots/${vault.sceneId}/s1.json`, JSON.stringify({ mapPath: `${camp}/scenes/Cave.atlasmap`, name: 'Cave' }));
    await vault.app.vault.create(`${camp}/snapshots/${vault.sceneId}/${vault.sceneId}.json`, '{}');
    await vault.app.vault.create(`${camp}/snapshots/tokens/goblin_1790000000000_abcdef.webp`, 'IMG');
    await vault.app.vault.create(`${camp}/snapshots/x/Lost.atlasmap`, MAP);
    await vault.app.vault.create(`${camp}/loot-history/device.json`, '{"format":1,"rolls":[]}');

    vault.files.delete(sidecar);
    vault.files.delete(`${camp}/tokens/goblin_1790000000000_abcdef.webp`);
    await vault.service.reconcileWithVault(new Set([`${camp}/tokens/goblin_1790000000000_abcdef.webp`]));

    const after = await vault.service.getAssets();
    // Nothing refers into Atlas' own folders; the scene whose record file went is its map again.
    expect(after.filter((asset) => /\/(snapshots|loot-history)\//.test(JSON.stringify(asset)))).toEqual([]);
    // The token keeps its record file, so it stays, its art missing.
    expect(await vault.service.getAssetById(vault.tokenId)).toMatchObject({ imagePath: `${camp}/tokens/goblin_1790000000000_abcdef.webp` });
    expect(after.filter((asset) => !before.has(asset.id)).map((asset) => [asset.type, asset.name])).toEqual([['scene', 'Cave']]);
  });
});

describe('recovered tokens', () => {
  it('take in a token video in a collection\'s tokens folder as they take in an image, and follow it when it moves', async () => {
    const vault = await setup();
    await vault.app.vault.create(`${camp}/tokens/wisp_1790000000000_abcdef.webm`, 'WEBM');
    await vault.service.reconcileWithVault();
    const wisp = (await vault.service.getAssets('Winter Camp', 'token')).find((token) => token.name === 'Wisp');
    expect(wisp).toMatchObject({ imagePath: `${camp}/tokens/wisp_1790000000000_abcdef.webm` });

    await moveOutside(vault, `${camp}/tokens/wisp_1790000000000_abcdef.webm`, `${camp}/tokens/Spirits/wisp_1790000000000_abcdef.webm`);
    await vault.service.reconcileWithVault();
    expect(await vault.service.getAssetById(wisp!.id)).toMatchObject({ imagePath: `${camp}/tokens/Spirits/wisp_1790000000000_abcdef.webm` });
  });

  it('keep a name the user gave them', async () => {
    const vault = await setup();
    await vault.app.vault.create(`${camp}/tokens/orc_1790000000000_abcdef.webp`, 'IMG');
    await vault.service.reconcileWithVault();
    const recovered = (await vault.service.getAssets('Winter Camp', 'token')).find((token) => token.id.includes('-recovered-'))!;
    expect(recovered.name).toBe('Orc');

    await vault.service.updateAsset(recovered.id, { name: 'Orc chieftain' });
    await vault.service.reconcileWithVault();
    expect((await vault.service.getAssetById(recovered.id))?.name).toBe('Orc chieftain');
  });
});

describe('a missing asset whose file has the name of a file that is no asset\'s', () => {
  const CAMPAIGN = 'atlas-vtt/campaigns/Wildemount/campaign.json';
  const RING = 'atlas-vtt/rings/campaign.json';
  const OWN = 'Other Game/campaign.json';
  const TEXT = JSON.stringify({ format: 1, id: 'c1', name: 'Wildemount' });

  it.each(['scenes', 'encounters'])('never takes that file for the asset\'s in %s, on a device that joins the vault', async (folder) => {
    const own = `${camp}/${folder}/campaign.json`;
    const map = `${camp}/scenes/Cave.atlasmap`;
    const before = createInMemoryApp({
      files: { [own]: JSON.stringify(folder === 'scenes' ? { mapPath: map } : { tokens: [] }), ...(folder === 'scenes' && { [map]: MAP }) },
    });
    await AssetService.getInstance(before.app).vaultChecked();
    before.files.delete(own);
    before.files.delete(map);
    AssetService.resetInstance();

    // The index came along with the folder, the device's own marks in local storage did not.
    const besideAssets = `${camp}/custom/campaign.json`;
    for (const paths of [[CAMPAIGN], [OWN], [RING], [CAMPAIGN, besideAssets]]) {
      AssetService.resetInstance();
      const own = Object.fromEntries(paths.map((path) => [path, TEXT]));
      const { app, files } = createInMemoryApp({ files: { ...Object.fromEntries(before.files), ...own } });
      await AssetService.getInstance(app).vaultChecked();
      expect(paths.map((path) => files.get(path)), paths.join()).toEqual(paths.map(() => TEXT));
    }
  });

  it('may be found again anywhere but as JSON outside the collections, or as a collection\'s own file', () => {
    expect(['atlas-vtt/campaigns/Wildemount/art/Goblin.webp', `${camp}/encounters/ambush.json`].map(isClaimable)).toEqual([true, true]);
    expect([`${camp}/collection.json`, `${camp}/install.json`, CAMPAIGN, RING, OWN].map(isClaimable)).toEqual([false, false, false, false, false]);
  });
});
