// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type Asset, type EncounterAsset, type GroupTokenRef } from '../../../src/app/services/AssetService';
import { carryOutAssetDelete, carryOutCollectionDelete, planAssetDelete, planCollectionDelete } from '../../../src/app/services/assetDelete';
import { transferAssets } from '../../../src/app/services/assetTransfer/assetTransfer';
import { RECORD_KEY, serializeRecord } from '../../../src/app/services/library/recordFile';
import { recoveredId } from '../../../src/app/services/vault-sync/recoveredIds';
import { COPY_SETTLE_MS, libraryClock } from '../../../src/app/services/library/libraryState';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const FEN = 'atlas-vtt/collections/Fen';
const COPY = 'atlas-vtt/collections/Fen copy';
const HAG_ART = 'atlas-vtt/assets/hag.webp';
const WOLF_ART = 'atlas-vtt/assets/wolf.webp';
const CACHE = 'atlas-vtt/.atlas-data/assets-metadata.json';
const AMBUSH_THUMBNAIL = 'app://vault/atlas-vtt/assets/encounter-thumbnails/ambush.png?1792500000000';

interface Device extends InMemoryApp {
  assets: AssetService;
}

let now = 1_000_000;
const realClock = libraryClock.now;
beforeAll(() => { libraryClock.now = (): number => now; });
afterAll(() => { libraryClock.now = realClock; });
beforeEach(() => AssetService.resetInstance());

async function device(files: Record<string, string>): Promise<Device> {
  AssetService.resetInstance();
  const vault = createInMemoryApp({ files, folders: ['atlas-vtt/collections'] });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  return { ...vault, assets };
}

const synced = (vault: InMemoryApp): Record<string, string> =>
  Object.fromEntries([...vault.files].filter(([path]) => !path.split('/').some((part) => part.startsWith('.'))));

const refTo = (token: Asset): GroupTokenRef => ({ id: token.id, name: token.name, imagePath: token.type === 'token' ? token.imagePath : '', size: 1 });

/** Fen holds the Hag and an ambush of the Hag and the Wolf, a token of the Hills. */
async function fenWithAmbush(): Promise<{ device: Device; hag: Asset; wolf: Asset; ambush: Asset }> {
  const a = await device({ [HAG_ART]: 'HAG', [WOLF_ART]: 'WOLF' });
  await a.assets.createCollection('Fen');
  await a.assets.createCollection('Hills');
  const hag = await a.assets.addTokenAsset({ name: 'Hag', imagePath: HAG_ART, collection: 'Fen', tags: [] });
  const wolf = await a.assets.addTokenAsset({ name: 'Wolf', imagePath: WOLF_ART, collection: 'Hills', tags: [] });
  const ambush = await a.assets.createEncounter({
    name: 'Ambush', collection: 'Fen', tags: ['ford'], thumbnailUrl: AMBUSH_THUMBNAIL, data: { description: 'At the ford' }, tokens: [refTo(hag), refTo(wolf)],
  });
  return { device: a, hag, wolf, ambush };
}

/** The file manager copies a collection's folder; the copy is taken in once it stood beside the original. */
async function copyFolder(target: InMemoryApp, from: string, to: string, source: InMemoryApp = target, only = (_path: string): boolean => true): Promise<void> {
  for (const [path, content] of [...source.files]) {
    if (path.startsWith(`${from}/`) && only(path)) await target.app.vault.adapter.write(to + path.slice(from.length), content);
  }
}

const copyFen = (target: InMemoryApp, from: InMemoryApp = target): Promise<void> => copyFolder(target, FEN, COPY, from);

async function settle(...devices: Device[]): Promise<void> {
  for (const d of devices) await d.assets.reconcileWithVault();
  now += COPY_SETTLE_MS;
  for (const d of devices) await d.assets.reconcileWithVault();
}

const encounterIn = async (d: Device, collection: string): Promise<EncounterAsset> =>
  (await d.assets.getAssets(collection, 'encounter'))[0] as EncounterAsset;
const tokenIn = async (d: Device, collection: string, name: string): Promise<Asset> =>
  (await d.assets.getAssets(collection, 'token')).find((token) => token.name === name)!;
const refIds = (encounter: EncounterAsset): { tokens: string[]; data: string[] } =>
  ({ tokens: encounter.tokens.map((ref) => ref.id), data: (encounter.data?.tokens ?? []).map((ref) => ref.id) });
const fileRefIds = (d: Device, encounter: Asset): string[] =>
  (JSON.parse(d.files.get(encounter.filePath!)!) as { tokens: GroupTokenRef[] }).tokens.map((ref) => ref.id);

describe('a collection folder copied in the file manager', () => {
  it("names the copy's own tokens in its encounters, and a token of a third collection as before", async () => {
    const { device: a, hag, wolf } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);

    const copiedHag = await tokenIn(a, 'Fen copy', 'Hag');
    expect(copiedHag.id).not.toBe(hag.id);
    const copied = await encounterIn(a, 'Fen copy');
    expect(refIds(copied)).toEqual({ tokens: [copiedHag.id, wolf.id], data: [copiedHag.id, wolf.id] });
    expect(fileRefIds(a, copied)).toEqual([copiedHag.id, wolf.id]);
    expect(refIds(await encounterIn(a, 'Fen')).tokens).toEqual([hag.id, wolf.id]);
    a.assets.cancelScheduledChecks();
  });

  it("keeps the name, tags, description and thumbnail of the copy's encounter", async () => {
    const { device: a } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);

    const copied = await encounterIn(a, 'Fen copy');
    expect(copied).toMatchObject({ name: 'Ambush', tags: ['ford'], thumbnailUrl: AMBUSH_THUMBNAIL, data: { description: 'At the ford' } });
    expect(JSON.parse(a.files.get(copied.filePath!)!)[RECORD_KEY]).toMatchObject({ id: copied.id, name: 'Ambush', tags: ['ford'], collection: 'Fen copy' });
    a.assets.cancelScheduledChecks();
  });

  it("names the copy's own token in the token state an encounter saved from a map keeps with a reference", async () => {
    const { device: a, hag, wolf } = await fenWithAmbush();
    const placed = (token: Asset): GroupTokenRef & EncounterAsset['tokens'][number] =>
      ({ ...refTo(token), state: { kind: 'token', name: token.name, imagePath: HAG_ART, assetId: token.id } });
    await a.assets.createEncounter({ name: 'Raid', collection: 'Fen', tags: [], data: { description: 'From the map' }, tokens: [placed(hag), placed(wolf)] });
    await copyFen(a);
    await settle(a);

    const copiedHag = await tokenIn(a, 'Fen copy', 'Hag');
    const copied = (await a.assets.getAssets('Fen copy', 'encounter') as EncounterAsset[]).find((group) => group.data?.description === 'From the map')!;
    expect(copied.tokens.map((ref) => ref.state?.assetId)).toEqual([copiedHag.id, wolf.id]);
    expect(copied.data?.tokens?.map((ref) => ref.state?.assetId)).toEqual([copiedHag.id, wolf.id]);
    a.assets.cancelScheduledChecks();
  });

  it('gives the copy the same ids on a device that takes it in from the copied files and on one that reads what the first wrote', async () => {
    const { device: a } = await fenWithAmbush();
    const b = await device(synced(a));
    await copyFen(a);
    // The sync brings b the copied files as the file manager made them, before a took them in.
    await copyFen(b, a);
    await settle(a, b);
    const c = await device(synced(a));

    const expected = refIds(await encounterIn(a, 'Fen copy'));
    expect(refIds(await encounterIn(b, 'Fen copy'))).toEqual(expected);
    expect(refIds(await encounterIn(c, 'Fen copy'))).toEqual(expected);
    expect(expected.tokens[0]).toBe((await tokenIn(b, 'Fen copy', 'Hag')).id);
    for (const d of [a, b, c]) d.assets.cancelScheduledChecks();
  });

  it("leaves the copy's encounter whole when the original's token is deleted", async () => {
    const { device: a, hag } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);
    const copied = await encounterIn(a, 'Fen copy');

    const plan = await planAssetDelete(a.app, a.assets, [hag.id]);
    expect(plan.encounters.map((group) => group.collection)).toEqual(['Fen']);
    await carryOutAssetDelete(a.app, a.assets, plan);
    await a.assets.reconcileWithVault();

    expect(refIds(await encounterIn(a, 'Fen copy'))).toEqual(refIds(copied));
    expect(a.files.has(HAG_ART)).toBe(true);
    a.assets.cancelScheduledChecks();
  });

  it("leaves the copy's encounter whole when the original collection is deleted", async () => {
    const { device: a } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);
    const copied = await encounterIn(a, 'Fen copy');

    const plan = await planCollectionDelete(a.app, a.assets, ['Fen']);
    expect(plan.encounters.map((group) => group.collection)).toEqual(['Fen']);
    await carryOutCollectionDelete(a.app, a.assets, ['Fen'], plan);
    await a.assets.reconcileWithVault();

    const after = await encounterIn(a, 'Fen copy');
    expect(after.tokens.map((ref) => ref.name)).toEqual(['Hag', 'Wolf']);
    expect(refIds(after).tokens[0]).toBe((await tokenIn(a, 'Fen copy', 'Hag')).id);
    expect(refIds(after)).toEqual(refIds(copied));
    a.assets.cancelScheduledChecks();
  });

  it("takes a token of the copy out of the copy's encounter, and names that encounter in the plan", async () => {
    const { device: a, hag, wolf } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);
    const copiedHag = await tokenIn(a, 'Fen copy', 'Hag');

    const plan = await planAssetDelete(a.app, a.assets, [copiedHag.id]);
    expect(plan.encounters.map((group) => group.collection)).toEqual(['Fen copy']);
    await carryOutAssetDelete(a.app, a.assets, plan);

    expect(refIds(await encounterIn(a, 'Fen copy')).tokens).toEqual([wolf.id]);
    expect(refIds(await encounterIn(a, 'Fen')).tokens).toEqual([hag.id, wolf.id]);
    a.assets.cancelScheduledChecks();
  });
});

describe('the files of a copied folder arriving at different times', () => {
  const isToken = (path: string): boolean => path.includes('/tokens/');

  it("names the copy's token in an encounter that arrives after that token was taken in", async () => {
    const { device: a, wolf } = await fenWithAmbush();
    await copyFolder(a, FEN, COPY, a, isToken);
    await settle(a);
    const copiedHag = await tokenIn(a, 'Fen copy', 'Hag');
    await copyFolder(a, FEN, COPY, a, (path) => !isToken(path));
    await settle(a);

    expect(refIds(await encounterIn(a, 'Fen copy')).tokens).toEqual([copiedHag.id, wolf.id]);
    a.assets.cancelScheduledChecks();
  });

  it('lets an encounter that has stood long enough wait for a token of its folder that has not', async () => {
    const { device: a, wolf } = await fenWithAmbush();
    await copyFolder(a, FEN, COPY, a, (path) => !isToken(path));
    await a.assets.reconcileWithVault();
    now += COPY_SETTLE_MS / 2;
    await copyFolder(a, FEN, COPY, a, isToken);
    await a.assets.reconcileWithVault();
    now += COPY_SETTLE_MS / 2;
    await a.assets.reconcileWithVault();
    expect(await a.assets.getAssets('Fen copy', 'encounter')).toEqual([]);

    now += COPY_SETTLE_MS / 2;
    await a.assets.reconcileWithVault();
    expect(refIds(await encounterIn(a, 'Fen copy')).tokens).toEqual([(await tokenIn(a, 'Fen copy', 'Hag')).id, wolf.id]);
    a.assets.cancelScheduledChecks();
  });

  it("names the copy's token in an encounter whose original was deleted while the copy waited", async () => {
    const { device: a, wolf, ambush } = await fenWithAmbush();
    await copyFen(a);
    await a.assets.reconcileWithVault();
    await a.assets.deleteAsset(ambush.id);
    await settle(a);

    const moved = await encounterIn(a, 'Fen copy');
    expect(moved).toMatchObject({ id: ambush.id, name: 'Ambush', tags: ['ford'] });
    expect(refIds(moved).tokens).toEqual([(await tokenIn(a, 'Fen copy', 'Hag')).id, wolf.id]);
    a.assets.cancelScheduledChecks();
  });
});

describe('references no copy made', () => {
  it('keeps a token of the original that the GM puts into an encounter of the copy', async () => {
    const { device: a, hag } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);

    const watch = await a.assets.createEncounter({ name: 'Watch', collection: 'Fen copy', tags: [], tokens: [refTo(hag)] });
    await settle(a);

    expect(refIds((await a.assets.getAssetById(watch.id)) as EncounterAsset).tokens).toEqual([hag.id]);
    a.assets.cancelScheduledChecks();
  });

  it("leaves the encounters of a collection a copied token is moved into as they are", async () => {
    const { device: a, hag } = await fenWithAmbush();
    const patrol = await a.assets.createEncounter({ name: 'Patrol', collection: 'Hills', tags: [], tokens: [refTo(hag)] });
    await copyFen(a);
    await settle(a);

    const copiedHag = await tokenIn(a, 'Fen copy', 'Hag');
    await transferAssets(a.app, a.assets, { assetIds: [copiedHag.id], targetCollectionId: 'Hills', mode: 'move' });
    await settle(a);

    expect(refIds((await a.assets.getAssetById(patrol.id)) as EncounterAsset).tokens).toEqual([hag.id]);
    a.assets.cancelScheduledChecks();
  });

  it("names the second copy's own tokens in a copy of a copy", async () => {
    const { device: a, wolf } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);
    await copyFolder(a, COPY, `${COPY} 2`);
    await settle(a);

    const copied = await encounterIn(a, 'Fen copy 2');
    const hagOfCopy = await tokenIn(a, 'Fen copy 2', 'Hag');
    expect(copied.name).toBe('Ambush');
    expect(refIds(copied)).toEqual({ tokens: [hagOfCopy.id, wolf.id], data: [hagOfCopy.id, wolf.id] });
    expect(refIds(await encounterIn(a, 'Fen copy')).tokens[0]).toBe((await tokenIn(a, 'Fen copy', 'Hag')).id);
    a.assets.cancelScheduledChecks();
  });
});

describe('a copy taken in by an Atlas that adopted its encounter before the copied tokens', () => {
  /**
   * The files and the cache such an Atlas left: the copy's encounter adopted from its file as a recovered
   * record, without name, tags or thumbnail, naming the original's tokens; the copy's tokens taken in as copies.
   */
  async function olderCopy(edited = false): Promise<{ files: Record<string, string>; hag: Asset; wolf: Asset; copiedHag: Asset; older: EncounterAsset }> {
    const { device: a, hag, wolf, ambush } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);
    const copiedHag = await tokenIn(a, 'Fen copy', 'Hag');
    const copied = await encounterIn(a, 'Fen copy');
    a.assets.cancelScheduledChecks();
    const back = (refs: GroupTokenRef[]): GroupTokenRef[] => refs.map((ref) => (ref.id === copiedHag.id ? { ...ref, id: hag.id } : ref));
    const adoptedAt = now;
    // That Atlas left the copied file under the original's name.
    const path = `${COPY}/encounters/${ambush.id}.json`;
    const older: EncounterAsset = {
      id: recoveredId('encounter', path), type: 'encounter', name: 'Encounter', tags: [], collection: 'Fen copy', filePath: path,
      createdAt: adoptedAt, modifiedAt: edited ? adoptedAt + 1 : adoptedAt, tokens: back(copied.tokens), data: { ...copied.data, tokens: back(copied.data!.tokens!) },
    };
    const files = Object.fromEntries(a.files);
    delete files[copied.filePath!];
    files[path] = serializeRecord(older);
    const cache = JSON.parse(files[CACHE]!) as { assets: Record<string, unknown> };
    delete cache.assets[copied.id];
    cache.assets[older.id] = older;
    files[CACHE] = JSON.stringify(cache);
    return { files, hag, wolf, copiedHag, older };
  }

  it("is repaired on the device that took it in: the copy's encounter names the copy's token, a third collection's stays", async () => {
    const { files, wolf, copiedHag, older } = await olderCopy();
    const a = await device(files);
    await a.assets.reconcileWithVault();

    const repaired = (await a.assets.getAssetById(older.id)) as EncounterAsset;
    expect(refIds(repaired)).toEqual({ tokens: [copiedHag.id, wolf.id], data: [copiedHag.id, wolf.id] });
    expect(fileRefIds(a, repaired)).toEqual([copiedHag.id, wolf.id]);
    expect(repaired.modifiedAt).toBe(older.modifiedAt);
    a.assets.cancelScheduledChecks();
  });

  it('is repaired the same way on a device that reads only its files', async () => {
    const { files, wolf, copiedHag, older } = await olderCopy();
    const { [CACHE]: _cache, ...vaultFiles } = files;
    const b = await device(vaultFiles);

    expect(refIds((await b.assets.getAssetById(older.id)) as EncounterAsset).tokens).toEqual([copiedHag.id, wolf.id]);
    b.assets.cancelScheduledChecks();
  });

  it("leaves alone a file an older Atlas wrote that lies elsewhere in the copy's folder under the name of the original's encounter", async () => {
    const { device: a, hag } = await fenWithAmbush();
    await copyFen(a);
    await settle(a);
    const original = await encounterIn(a, 'Fen');
    const path = `${COPY}/encounters/sub/${original.id}.json`;
    await a.app.vault.adapter.write(path, JSON.stringify({ name: 'Watch', tokens: [refTo(hag)] }));
    await a.assets.reconcileWithVault();

    const adopted = (await a.assets.getAssets('Fen copy', 'encounter') as EncounterAsset[]).find((group) => group.filePath === path)!;
    expect(adopted.id).toBe(recoveredId('encounter', path));
    expect(refIds(adopted).tokens).toEqual([hag.id]);
    a.assets.cancelScheduledChecks();
  });

  it('is left alone once the GM has edited it, since what it names may be their choice', async () => {
    const { files, hag, wolf, older } = await olderCopy(true);
    const a = await device(files);
    await a.assets.reconcileWithVault();

    expect(refIds((await a.assets.getAssetById(older.id)) as EncounterAsset).tokens).toEqual([hag.id, wolf.id]);
    a.assets.cancelScheduledChecks();
  });
});
