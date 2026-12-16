// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type Asset, type EncounterAsset, type TokenAsset } from '../../../src/app/services/AssetService';
import { COPY_SETTLE_MS, libraryClock } from '../../../src/app/services/library/libraryState';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const FEN = 'atlas-vtt/collections/Fen';
const COPY = 'atlas-vtt/collections/Fen copy';
const HILLS = 'atlas-vtt/collections/Hills';

interface Device extends InMemoryApp {
  assets: AssetService;
}

let now = 1_000_000;
const realClock = libraryClock.now;
beforeAll(() => { libraryClock.now = (): number => now; });
afterAll(() => { libraryClock.now = realClock; });
beforeEach(() => AssetService.resetInstance());

/** Fen holds the Hag, whose art lies in Fen's folder, and an ambush of the Hag. */
async function fenWithHag(): Promise<{ device: Device; hag: TokenAsset }> {
  const vault = createInMemoryApp({ files: {}, folders: ['atlas-vtt/collections'] });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Fen');
  const imagePath = `${FEN}/tokens/hag.webp`;
  await vault.app.vault.create(imagePath, 'HAG');
  const hag = await assets.addTokenAsset({ name: 'Hag', imagePath, collection: 'Fen', tags: [] }) as TokenAsset;
  await assets.createEncounter({ name: 'Ambush', collection: 'Fen', tags: [], tokens: [{ id: hag.id, name: hag.name, imagePath, size: 1 }] });
  return { device: { ...vault, assets }, hag };
}

async function copyFolder(d: InMemoryApp, from: string, to: string): Promise<void> {
  for (const [path, content] of [...d.files]) {
    if (path.startsWith(`${from}/`)) await d.app.vault.adapter.write(to + path.slice(from.length), content);
  }
}

async function settle(d: Device): Promise<void> {
  await d.assets.reconcileWithVault();
  now += COPY_SETTLE_MS;
  await d.assets.reconcileWithVault();
}

const tokensIn = async (d: Device, collection: string): Promise<Asset[]> => d.assets.getAssets(collection, 'token');

describe('the art of a copied folder that waits to settle', () => {
  it("stays the waiting copy's when the art of a settled copy goes: another device renamed its copy before it settled", async () => {
    const { device: a } = await fenWithHag();
    await copyFolder(a, FEN, COPY);
    await settle(a);
    const [copiedHag] = await tokensIn(a, 'Fen copy');

    // The other device renamed its copy to Hills before it settled: the sync brings Hills and takes Fen copy's art away.
    await copyFolder(a, FEN, HILLS);
    await a.app.vault.adapter.remove(`${COPY}/tokens/hag.webp`);
    await a.assets.reconcileWithVault(new Set([`${COPY}/tokens/hag.webp`]));

    expect(await a.assets.getAssetById(copiedHag!.id)).toMatchObject({ collection: 'Fen copy', imagePath: `${COPY}/tokens/hag.webp` });
    now += COPY_SETTLE_MS;
    await a.assets.reconcileWithVault();
    const [hillsHag] = await tokensIn(a, 'Hills');
    expect(hillsHag).toMatchObject({ name: 'Hag', imagePath: `${HILLS}/tokens/hag.webp` });
    const [hillsAmbush] = await a.assets.getAssets('Hills', 'encounter') as EncounterAsset[];
    expect(hillsAmbush!.tokens.map((ref) => ref.id)).toEqual([hillsHag!.id]);
    const [copiedAmbush] = await a.assets.getAssets('Fen copy', 'encounter') as EncounterAsset[];
    expect(copiedAmbush!.tokens.map((ref) => ref.id)).toEqual([copiedHag!.id]);
    a.assets.cancelScheduledChecks();
  });

  it("stays the waiting copy's when the original's art goes", async () => {
    const { device: a, hag } = await fenWithHag();
    await copyFolder(a, FEN, COPY);
    await a.assets.reconcileWithVault();
    await a.app.vault.adapter.remove(`${FEN}/tokens/hag.webp`);
    await a.assets.reconcileWithVault(new Set([`${FEN}/tokens/hag.webp`]));

    expect(await a.assets.getAssetById(hag.id)).toMatchObject({ collection: 'Fen', imagePath: `${FEN}/tokens/hag.webp` });
    now += COPY_SETTLE_MS;
    await a.assets.reconcileWithVault();
    expect(await tokensIn(a, 'Fen copy')).toEqual([expect.objectContaining({ name: 'Hag', imagePath: `${COPY}/tokens/hag.webp` })]);
    a.assets.cancelScheduledChecks();
  });
});
