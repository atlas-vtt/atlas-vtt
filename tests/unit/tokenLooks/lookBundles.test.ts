// JSZip needs Node's ArrayBuffer realm; jsdom's differs and its Blob support is absent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { AssetService, type EncounterAsset, type TokenAsset } from '../../../src/app/services/AssetService';
import { exportCollectionBundle, prepareCollectionExport } from '../../../src/app/services/collectionBundle/collectionExport';
import { openCollectionImport } from '../../../src/app/services/collectionBundle/collectionImport';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

// Covers are drawn on a canvas, which Node lacks.
vi.mock('../../../src/app/imageProcessing/imageProcessing', () => ({
  optimizeImage: vi.fn(async (source: Blob) => ({ image: source, thumbnail: null, preview: null })),
}));

const RINGS = 'atlas-vtt/rings';
const ART = 'atlas-vtt/assets/goblin.webp';
const WHOLE = 'atlas-vtt/assets/goblin-whole.webp';
const BACKDROP = 'atlas-vtt/assets/swamp.webp';
const MASK = 'atlas-vtt/assets/goblin-mask.png';
const MAP_PATH = 'atlas-vtt/collections/Fen/scenes/Bog.atlasmap';
const BONE = { name: 'Bone', picture: 'bone.webp', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.4, colouring: 'recolour' as const };

const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

interface Vault { vault: InMemoryApp; app: App; assets: AssetService; rings: RingLibrary }
const opened: RingLibrary[] = [];

async function vaultWith(files: Record<string, string> = {}): Promise<Vault> {
  const vault = createInMemoryApp({ files });
  const rings = RingLibrary.forApp(vault.app);
  opened.push(rings);
  await rings.load();
  AssetService.resetInstance();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  return { vault, app: vault.app, assets, rings };
}

async function addRing({ rings }: Vault, picture = 'BONE', fields: Partial<typeof BONE> = {}): Promise<string> {
  const ring = { ...BONE, ...fields };
  return (await rings.add(ring, { [ring.picture]: bytes(picture) })).ring.id;
}

const mapFile = (tokens: Record<string, unknown>): string => JSON.stringify({
  version: 4,
  state: { schema: 'atlas-vtt', version: 4, mapPath: MAP_PATH, background: null, grid: null, camera: { x: 0, y: 0, scale: 1 }, objects: { tokens, fog: {}, pins: {}, texts: {}, drawings: {}, walls: {}, lights: {} } },
}, null, 2);

/** "Fen": a goblin wearing the vault's Bone ring with whole art and a swamp behind it, placed on Bog, and an encounter of it. */
async function creator(look: (ring: string) => TokenLook = (ring) => ({ ring, art: { picture: WHOLE, scale: 1.2, x: 0, y: -0.1 }, background: { picture: BACKDROP } })): Promise<Vault & { ring: string; goblin: TokenAsset }> {
  const vault = await vaultWith();
  const ring = await addRing(vault);
  await vault.assets.createCollection('Fen');
  for (const [path, content] of [[ART, 'GOBLIN'], [WHOLE, 'WHOLE'], [BACKDROP, 'SWAMP']] as const) await vault.app.vault.createBinary(path, bytes(content));
  const goblin = await vault.assets.addTokenAsset({ name: 'Goblin', imagePath: ART, collection: 'Fen', tags: [], look: look(ring) });
  await vault.app.vault.create(MAP_PATH, mapFile({ t1: { id: 't1', kind: 'character', x: 0, y: 0, imagePath: ART, assetId: goblin.id, name: 'Goblin', showRing: true } }));
  await vault.assets.addAsset({ type: 'scene', name: 'Bog', collection: 'Fen', tags: [], data: { mapPath: MAP_PATH } });
  await vault.assets.addAsset({ type: 'encounter', name: 'Ambush', collection: 'Fen', tags: [], tokens: [{ id: goblin.id, name: 'Goblin', imagePath: ART, state: { kind: 'character', imagePath: ART, look: look(ring) } } as EncounterAsset['tokens'][number]] });
  return { ...vault, ring, goblin };
}

async function release({ app, assets }: Vault, version = 1): Promise<Blob> {
  const preview = await prepareCollectionExport(app, assets, 'Fen');
  const bundle = await exportCollectionBundle(app, assets, preview, { kind: 'release', version });
  await bundle.commit();
  return bundle.blob;
}

async function importInto({ app, assets }: Vault, blob: Blob): Promise<void> {
  const session = await openCollectionImport(app, assets, blob);
  await session.apply({});
}

async function zipOf(blob: Blob): Promise<import('jszip')> {
  const { default: JSZip } = await import('jszip');
  return JSZip.loadAsync(await blob.arrayBuffer());
}

interface Manifest { format: number; rings?: Array<{ record: Record<string, unknown>; files: Array<{ name: string; sha256: string }> }>; files: Array<{ vaultPath: string; role: string; owners?: string[] }> }
const manifestOf = async (blob: Blob): Promise<Manifest> => JSON.parse(await (await zipOf(blob)).file('manifest.json')!.async('string')) as Manifest;

const ringFiles = ({ vault }: Vault): string[] => [...vault.files.keys()].filter((path) => path.startsWith(`${RINGS}/`)).sort();
const tokenIn = async ({ assets }: Vault): Promise<TokenAsset> => (await assets.getAssets(undefined, 'token')).find((token) => token.name === 'Goblin')!;
const placedLook = ({ vault }: Vault): TokenLook | undefined => (JSON.parse(vault.files.get(MAP_PATH)!) as { state: { objects: { tokens: Record<string, { look?: TokenLook }> } } }).state.objects.tokens.t1?.look;
const encounterLook = async ({ assets }: Vault): Promise<TokenLook | undefined> =>
  ((await assets.getAssets(undefined, 'encounter'))[0] as EncounterAsset).tokens?.[0]?.state?.look;

beforeEach(() => { AssetService.resetInstance(); });
afterEach(() => {
  for (const library of opened.splice(0)) library.destroy();
});

describe('a bundle carries the rings and pictures its looks name', () => {
  it('packs the vault\'s own ring once, outside the files an older Atlas places, and every picture a look names', async () => {
    const fen = await creator();
    const blob = await release(fen);
    const manifest = await manifestOf(blob);

    expect(manifest.format).toBe(6);
    expect(manifest.rings).toEqual([{ record: expect.objectContaining({ id: fen.ring, name: 'Bone', picture: `${fen.ring}-bone.webp`, span: 1.4 }), files: [{ name: `${fen.ring}-bone.webp`, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }] }]);
    expect(await (await zipOf(blob)).file(`rings/${fen.ring}/${fen.ring}-bone.webp`)!.async('string')).toBe('BONE');
    expect(manifest.files.filter((file) => file.vaultPath.startsWith(RINGS))).toEqual([]);
    expect(manifest.files.filter((file) => [WHOLE, BACKDROP].includes(file.vaultPath)).map(({ vaultPath, role }) => [vaultPath, role]).sort())
      .toEqual([[WHOLE, 'token-image'], [BACKDROP, 'token-image']]);
  });

  it('names a built-in ring only', async () => {
    const fen = await creator(() => ({ ring: 'atlas:oak' }));
    expect((await manifestOf(await release(fen))).rings).toBeUndefined();
  });

  it('reports a ring the vault lacks as missing, and carries none', async () => {
    const fen = await creator(() => ({ ring: 'ring_1_gone' }));
    const preview = await prepareCollectionExport(fen.app, fen.assets, 'Fen');
    expect(preview.missing).toContainEqual({ path: `${RINGS}/ring_1_gone.json`, role: 'token-image', assetName: 'Goblin' });
    expect((await manifestOf((await exportCollectionBundle(fen.app, fen.assets, preview, { kind: 'release', version: 1 })).blob)).rings).toBeUndefined();
  });

  it('carries the look of a library token that stays behind onto the scene\'s placed tokens', async () => {
    const fen = await creator();
    const preview = await prepareCollectionExport(fen.app, fen.assets, 'Fen');
    const bundle = await exportCollectionBundle(fen.app, fen.assets, preview, { kind: 'release', version: 1, excluded: new Set([`asset:${fen.goblin.id}`]) });
    const map = JSON.parse(await (await zipOf(bundle.blob)).file(`files/${MAP_PATH}`)!.async('string')) as { state: { objects: { tokens: Record<string, { look?: TokenLook }> } } };
    expect(map.state.objects.tokens.t1?.look).toEqual(fen.goblin.look);
    expect((await manifestOf(bundle.blob)).rings?.map(({ record }) => record.id)).toEqual([fen.ring]);
    // The vault's own scene is left as it was.
    expect(placedLook(fen)).toBeUndefined();
  });
});

describe('importing the rings a bundle carries', () => {
  it('into an empty vault, brings the ring under its id and the pictures where the looks find them', async () => {
    const fen = await creator();
    const blob = await release(fen);
    const empty = await vaultWith();
    await importInto(empty, blob);

    expect(ringFiles(empty)).toEqual([`${RINGS}/${fen.ring}-bone.webp`, `${RINGS}/${fen.ring}.json`]);
    expect(empty.rings.get(fen.ring)?.ring).toMatchObject({ name: 'Bone', span: 1.4 });
    expect((await tokenIn(empty)).look).toEqual(fen.goblin.look);
    expect(empty.vault.files.get(WHOLE)).toBe('WHOLE');
    expect(empty.vault.files.get(BACKDROP)).toBe('SWAMP');
  });

  it('that fails, leaves the vault\'s rings as they were, in its files and in the library', async () => {
    const fen = await creator();
    const blob = await release(fen);
    const empty = await vaultWith();
    vi.spyOn(empty.assets, 'commitCollectionImport').mockRejectedValueOnce(new Error('The disk is full'));

    await expect(importInto(empty, blob)).rejects.toThrow('disk is full');

    expect(ringFiles(empty)).toEqual([]);
    expect(empty.rings.get(fen.ring)).toBeNull();
    expect(empty.rings.pathOf(fen.ring)).toBeNull();
  });

  it('into the vault that made it, adds nothing twice', async () => {
    const fen = await creator();
    const blob = await release(fen);
    const before = ringFiles(fen);
    await importInto(fen, blob);
    expect(ringFiles(fen)).toEqual(before);
    expect((await tokenIn(fen)).look?.ring).toBe(fen.ring);
  });

  it('into a vault whose ring of the same id shows something else, comes in under a new id that every look follows', async () => {
    const fen = await creator();
    const blob = await release(fen);
    const other = await vaultWith({
      [`${RINGS}/${fen.ring}.json`]: JSON.stringify({ format: 1, id: fen.ring, name: 'Thorns', picture: 'thorns.webp', opening: { x: 0, y: 0, radius: 0.6 }, span: 1, colouring: 'none' }),
      [`${RINGS}/thorns.webp`]: 'THORNS',
    });
    await importInto(other, blob);

    const worn = (await tokenIn(other)).look?.ring;
    expect(worn).not.toBe(fen.ring);
    expect(other.rings.get(worn!)?.ring).toMatchObject({ name: 'Bone', picture: `${worn}-bone.webp` });
    expect(other.vault.files.get(`${RINGS}/${worn}-bone.webp`)).toBe('BONE');
    expect(other.rings.get(fen.ring)?.ring.name).toBe('Thorns');
    expect(placedLook(other)).toBeUndefined();
    expect((await encounterLook(other))?.ring).toBe(worn);
  });

  it('into a vault that has the same ring under another id, wears that one', async () => {
    const fen = await creator();
    const blob = await release(fen);
    const other = await vaultWith();
    const same = await addRing(other, 'BONE', { name: 'My bone' });
    const before = ringFiles(other);
    await importInto(other, blob);

    expect(ringFiles(other)).toEqual(before);
    expect((await tokenIn(other)).look?.ring).toBe(same);
    expect((await encounterLook(other))?.ring).toBe(same);
  });

  it('gives a picture whose path holds another file in the vault a path of its own, which the look follows', async () => {
    const fen = await creator();
    const blob = await release(fen);
    const other = await vaultWith({ [WHOLE]: 'SOMEONE ELSE' });
    await importInto(other, blob);
    const picture = (await tokenIn(other)).look?.art?.picture;
    expect(picture).not.toBe(WHOLE);
    expect(other.vault.files.get(picture!)).toBe('WHOLE');
    expect(other.vault.files.get(WHOLE)).toBe('SOMEONE ELSE');
  });

  it('on an update whose ring changed, brings the new one beside the vault\'s and the looks wear it, once', async () => {
    const fen = await creator();
    const other = await vaultWith();
    await importInto(other, await release(fen, 1));
    fen.rings.update(fen.ring, { span: 2 });
    const update = await release(fen, 2);

    await importInto(other, update);
    const worn = (await tokenIn(other)).look?.ring;
    expect(worn).not.toBe(fen.ring);
    expect(other.rings.get(worn!)?.ring.span).toBe(2);
    expect(other.rings.get(fen.ring)?.ring.span).toBe(1.4);
    expect((await encounterLook(other))?.ring).toBe(worn);

    const before = ringFiles(other);
    await importInto(other, update);
    expect(ringFiles(other)).toEqual(before);
    expect((await tokenIn(other)).look?.ring).toBe(worn);
  });

  it('makes the same bundle as before for a collection without looks', async () => {
    const fen = await creator(() => ({}));
    const manifest = await manifestOf(await release(fen));
    expect(manifest).not.toHaveProperty('rings');
    expect(Object.keys(manifest)).toEqual(['format', 'exportedAt', 'collection', 'release', 'assets', 'files']);
  });
});

describe('a bundle made to harm', () => {
  async function tampered(change: (manifest: Manifest, zip: import('jszip')) => void): Promise<Blob> {
    const fen = await creator();
    const zip = await zipOf(await release(fen));
    const manifest = await manifestOf(await zip.generateAsync({ type: 'blob' }));
    change(manifest, zip);
    zip.file('manifest.json', JSON.stringify(manifest));
    return zip.generateAsync({ type: 'blob' });
  }

  it('passes by a ring whose picture lies outside the rings folder, whose id is a path or a built-in\'s, or that is no ring', async () => {
    for (const record of [
      { id: 'ring_x', picture: '../../.obsidian/evil.js' },
      { id: '../escape', picture: 'a.webp' },
      { id: 'atlas:iron', picture: 'a.webp' },
      { id: 'ring_y', name: 'No picture' },
      { id: 'ring_z', picture: 'z.json' },
    ]) {
      const blob = await tampered((manifest, zip) => {
        const name = String(record.picture ?? 'none');
        zip.file(`rings/${record.id}/${name}`, 'EVIL');
        manifest.rings = [{ record, files: [{ name, sha256: 'f'.repeat(64) }] }];
      });
      const target = await vaultWith();
      await importInto(target, blob);
      expect(ringFiles(target)).toEqual([]);
      expect([...target.vault.files.keys()].some((path) => path.includes('evil') || path.includes('escape'))).toBe(false);
    }
  });

  it('refuses a ring picture that does not match its checksum', async () => {
    const blob = await tampered((manifest, zip) => {
      const ring = manifest.rings![0]!;
      zip.file(`rings/${String(ring.record.id)}/${ring.files[0]!.name}`, 'SWAPPED');
    });
    const target = await vaultWith();
    await expect(openCollectionImport(target.app, target.assets, blob)).rejects.toThrow();
    expect(ringFiles(target)).toEqual([]);
  });

  it('keeps huge numbers in the file and within what a token can show when drawn', async () => {
    const blob = await tampered((manifest) => {
      const ring = manifest.rings![0]!;
      ring.record = { ...ring.record, span: 1e300, aspect: 1e300, opening: { x: 1e300, y: -1e300, radius: 1e300 } };
    });
    const target = await vaultWith();
    await importInto(target, blob);
    const [own] = target.rings.list().filter((entry) => !entry.builtIn);
    expect(own?.shown).toMatchObject({ span: 3, aspect: 3, opening: { x: 1, y: -3, radius: 1 } });
  });

  it('passes by rings past the most a bundle may carry', async () => {
    const blob = await tampered((manifest) => {
      const ring = manifest.rings![0]!;
      manifest.rings = [...Array.from({ length: 300 }, (_, n) => ({ record: { ...ring.record, id: `ring_${n}` }, files: [{ name: 'gone.webp', sha256: 'a'.repeat(64) }] })), ring];
    });
    const target = await vaultWith();
    await importInto(target, blob);
    expect(ringFiles(target)).toEqual([]);
  });
});
