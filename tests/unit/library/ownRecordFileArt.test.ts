// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { libraryClock } from '../../../src/app/services/library/libraryState';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const FEN = 'atlas-vtt/collections/Fen';
const HILLS = 'atlas-vtt/collections/Hills';
const CRYPT = 'atlas-vtt/collections/Crypt';

interface Device extends InMemoryApp {
  assets: AssetService;
}

let now = 1_000_000;
const realClock = libraryClock.now;
beforeAll(() => { libraryClock.now = (): number => now; });
afterAll(() => { libraryClock.now = realClock; });
beforeEach(() => AssetService.resetInstance());

/** Fen holds the Hag, Hills the Wolf, each with its art in its collection's folder. */
async function fenAndHills(): Promise<{ device: Device; hag: TokenAsset }> {
  const vault = createInMemoryApp({ files: {}, folders: ['atlas-vtt/collections'] });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Fen');
  await assets.createCollection('Hills');
  await vault.app.vault.create(`${FEN}/tokens/hag.webp`, 'HAG');
  const hag = await assets.addTokenAsset({ name: 'Hag', imagePath: `${FEN}/tokens/hag.webp`, collection: 'Fen', tags: [] }) as TokenAsset;
  await vault.app.vault.create(`${HILLS}/tokens/wolf.webp`, 'WOLF');
  await assets.addTokenAsset({ name: 'Wolf', imagePath: `${HILLS}/tokens/wolf.webp`, collection: 'Hills', tags: [] });
  return { device: { ...vault, assets }, hag };
}

const synced = (d: InMemoryApp): Map<string, string> => new Map([...d.files].filter(([path]) => !path.split('/').some((part) => part.startsWith('.'))));

/** The Hag's art and record file moved from Fen to Hills in the file manager, contents unchanged; returns the paths that went. */
async function moveHagToHills(d: InMemoryApp): Promise<Set<string>> {
  const gone = new Set<string>();
  for (const [path, content] of [...d.files]) {
    if (!path.startsWith(`${FEN}/tokens/`)) continue;
    await d.app.vault.adapter.write(HILLS + path.slice(FEN.length), content);
    await d.app.vault.adapter.remove(path);
    gone.add(path);
  }
  return gone;
}

/**
 * A second device starts from `a`'s files and moves the Hag into Hills in the file manager, as `move` does, while `a`
 * renames Hills to Moor; the sync then brings the rename: Moor's files arrive, the files Hills held on both devices go.
 */
async function moveWhileRenamed(a: Device, move: (b: Device) => Promise<void>): Promise<Device> {
  const shared = synced(a);
  AssetService.resetInstance();
  const vault = createInMemoryApp({ files: Object.fromEntries(shared), folders: ['atlas-vtt/collections'] });
  const b: Device = { ...vault, assets: AssetService.getInstance(vault.app) };
  await b.assets.initialize();
  await move(b);
  await a.assets.renameCollection('Hills', 'Moor');
  const deleted = new Set<string>();
  for (const [path, content] of synced(a)) if (!shared.has(path)) await b.app.vault.adapter.write(path, content);
  for (const path of shared.keys()) {
    if (!path.startsWith(`${HILLS}/`) || a.files.has(path)) continue;
    await b.app.vault.adapter.remove(path);
    deleted.add(path);
  }
  await b.assets.reconcileWithVault(deleted);
  a.assets.cancelScheduledChecks();
  return b;
}

describe('a record whose only file names another collection as the one it was written for', () => {
  it('follows its art moved with that file before this device wrote its library files, and keeps its newer edit', async () => {
    const { device: d, hag } = await fenAndHills();
    const file = `${FEN}/tokens/${hag.id}.json`;
    const before = d.files.get(file)!.replace(/"modifiedAt": \d+/, '"modifiedAt": 1');
    await d.assets.updateAsset(hag.id, { name: 'Elder hag' });
    await d.app.vault.adapter.write(file, before);
    const deleted = await moveHagToHills(d);
    d.localStorage.clear();
    await d.assets.reconcileWithVault(deleted);

    expect(await d.assets.getAssetById(hag.id)).toMatchObject({ name: 'Elder hag', collection: 'Hills', imagePath: `${HILLS}/tokens/hag.webp` });
    expect(d.files.has(`${HILLS}/tokens/${hag.id}.json`)).toBe(true);
    d.assets.cancelScheduledChecks();
  });

  it('follows its art when that file is of a newer format, so never rewritten, and the folder it went to is renamed on another device', async () => {
    const { device: a, hag } = await fenAndHills();
    const file = `${FEN}/tokens/${hag.id}.json`;
    await a.app.vault.adapter.write(file, a.files.get(file)!.replace('"format": 1', '"format": 2'));
    await a.assets.reconcileWithVault();
    const b = await moveWhileRenamed(a, async (device) => { await device.assets.reconcileWithVault(await moveHagToHills(device)); });

    expect(await b.assets.getAssetById(hag.id)).toMatchObject({ collection: 'Hills', imagePath: `${HILLS}/tokens/hag.webp` });
    expect(b.files.has(`${HILLS}/tokens/${hag.id}.json`)).toBe(true);
    b.assets.cancelScheduledChecks();
  });

  it('follows its art and keeps that file when the closing save could not rewrite it and the folder it went to is renamed on another device', async () => {
    const { device: a, hag } = await fenAndHills();
    const b = await moveWhileRenamed(a, async (device) => {
      const write = vi.spyOn(device.app.vault, 'process').mockImplementation(async (target) => {
        if (target.path === `${HILLS}/tokens/${hag.id}.json`) throw new Error('EACCES: permission denied');
        return '';
      });
      await expect(device.assets.reconcileWithVault(await moveHagToHills(device))).rejects.toThrow('could not save');
      write.mockRestore();
    });

    expect(await b.assets.getAssetById(hag.id)).toMatchObject({ collection: 'Hills', imagePath: `${HILLS}/tokens/hag.webp` });
    expect(b.files.has(`${HILLS}/tokens/${hag.id}.json`)).toBe(true);
    b.assets.cancelScheduledChecks();
  });
});

describe('art two records share, moved with both their files', () => {
  /** Fen and Hills, and the Crone in Fen drawn with the Hag's art. */
  async function sharedArt(): Promise<{ device: Device; hag: TokenAsset }> {
    const { device, hag } = await fenAndHills();
    await device.assets.addTokenAsset({ name: 'Crone', imagePath: `${FEN}/tokens/hag.webp`, collection: 'Fen', tags: [] });
    return { device, hag };
  }

  it('is followed by the first of them when the folder it went to is renamed on another device', async () => {
    const { device: a, hag } = await sharedArt();
    const b = await moveWhileRenamed(a, async (device) => { await device.assets.reconcileWithVault(await moveHagToHills(device)); });

    expect(await b.assets.getAssetById(hag.id)).toMatchObject({ imagePath: `${HILLS}/tokens/hag.webp` });
    expect(b.files.has(`${HILLS}/tokens/${hag.id}.json`)).toBe(true);
    b.assets.cancelScheduledChecks();
  });

  it('is followed by the first of them on a device that has not written its library files', async () => {
    const { device: d, hag } = await sharedArt();
    const deleted = await moveHagToHills(d);
    d.localStorage.clear();
    await d.assets.reconcileWithVault(deleted);

    expect(await d.assets.getAssetById(hag.id)).toMatchObject({ collection: 'Hills', imagePath: `${HILLS}/tokens/hag.webp` });
    expect(d.files.has(`${HILLS}/tokens/${hag.id}.json`)).toBe(true);
    d.assets.cancelScheduledChecks();
  });
});

describe('art described by another version of a record file', () => {
  it("is its record's own when that version was written for the folder it lies in: a move on one device raced an edit on another", async () => {
    const { device: d, hag } = await fenAndHills();
    await d.app.vault.adapter.write(`${HILLS}/tokens/${hag.id}.json`, d.files.get(`${FEN}/tokens/${hag.id}.json`)!.replaceAll('Fen', 'Hills'));
    await d.app.vault.adapter.write(`${HILLS}/tokens/hag.webp`, 'HAG');
    await d.app.vault.adapter.remove(`${FEN}/tokens/hag.webp`);
    await d.assets.reconcileWithVault(new Set([`${FEN}/tokens/hag.webp`]));

    expect(await d.assets.getAssetById(hag.id)).toMatchObject({ collection: 'Hills', imagePath: `${HILLS}/tokens/hag.webp` });
    d.assets.cancelScheduledChecks();
  });

  it('is taken by no other record whose art of the same name went', async () => {
    const { device: d, hag } = await fenAndHills();
    await d.assets.createCollection('Crypt');
    await d.app.vault.create(`${CRYPT}/tokens/hag.webp`, 'CRYPT HAG');
    const ghoul = await d.assets.addTokenAsset({ name: 'Ghoul', imagePath: `${CRYPT}/tokens/hag.webp`, collection: 'Crypt', tags: [] }) as TokenAsset;
    // A sync conflict left a version of the Hag's record written for Hills, beside art of the same name.
    await d.app.vault.adapter.write(`${HILLS}/tokens/hag.webp`, 'HAG');
    await d.app.vault.adapter.write(`${HILLS}/tokens/${hag.id}.json`, d.files.get(`${FEN}/tokens/${hag.id}.json`)!.replaceAll('Fen', 'Hills'));
    await d.assets.reconcileWithVault();
    await d.app.vault.adapter.remove(`${CRYPT}/tokens/hag.webp`);
    await d.assets.reconcileWithVault(new Set([`${CRYPT}/tokens/hag.webp`]));

    expect(await d.assets.getAssetById(ghoul.id)).toMatchObject({ collection: 'Crypt', imagePath: `${CRYPT}/tokens/hag.webp` });
    expect(await d.assets.getAssetById(hag.id)).toMatchObject({ collection: 'Fen', imagePath: `${FEN}/tokens/hag.webp` });
    d.assets.cancelScheduledChecks();
  });
});

describe("art at the place a deleted record's file of a newer format describes", () => {
  /** Fen's Hag, whose record file a newer Atlas wrote, deleted; Crypt made for a token drawn with art of the same name. */
  async function hagDeleted(): Promise<Device> {
    const { device: d, hag } = await fenAndHills();
    const file = `${FEN}/tokens/${hag.id}.json`;
    await d.app.vault.adapter.write(file, d.files.get(file)!.replace('"format": 1', '"format": 2'));
    await d.assets.reconcileWithVault();
    await d.assets.deleteAsset(hag.id);
    expect(d.files.has(file)).toBe(true);
    await d.assets.createCollection('Crypt');
    await d.app.vault.create(`${CRYPT}/tokens/hag.webp`, 'CRYPT HAG');
    return d;
  }

  /** The Ghoul's art moved from Crypt into Fen in the file manager, and the vault check that follows. */
  async function moveGhoulArtToFen(d: Device): Promise<void> {
    await d.app.vault.adapter.write(`${FEN}/tokens/hag.webp`, 'CRYPT HAG');
    await d.app.vault.adapter.remove(`${CRYPT}/tokens/hag.webp`);
    await d.assets.reconcileWithVault(new Set([`${CRYPT}/tokens/hag.webp`]));
  }

  it('is followed by a recorded token whose art moved there', async () => {
    const d = await hagDeleted();
    const ghoul = await d.assets.addTokenAsset({ name: 'Ghoul', imagePath: `${CRYPT}/tokens/hag.webp`, collection: 'Crypt', tags: [] }) as TokenAsset;
    await moveGhoulArtToFen(d);

    expect(await d.assets.getAssetById(ghoul.id)).toMatchObject({ collection: 'Fen', imagePath: `${FEN}/tokens/hag.webp` });
    d.assets.cancelScheduledChecks();
  });

  it('is followed by a token recovered from its art', async () => {
    const d = await hagDeleted();
    await d.assets.reconcileWithVault();
    const [ghoul] = await d.assets.getAssets('Crypt', 'token');
    await moveGhoulArtToFen(d);

    expect(await d.assets.getAssetById(ghoul!.id)).toMatchObject({ collection: 'Fen', imagePath: `${FEN}/tokens/hag.webp` });
    d.assets.cancelScheduledChecks();
  });
});
