// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/app/plugin/atlasLeaves', () => ({ getLoadedAtlasView: () => null }));

import { TFile } from 'obsidian';
import { AssetService, type EncounterAsset, type TokenAsset } from '../../../src/app/services/AssetService';
import { lookPictureName } from '../../../src/app/services/assetImageFiles';
import { transferAssets } from '../../../src/app/services/assetTransfer/assetTransfer';
import { FileReferenceService } from '../../../src/app/services/FileReferenceService';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { createSnapshot } from '../../../src/app/snapshots/sceneSnapshotFormat';
import { sceneSnapshotFolder } from '../../../src/app/snapshots/snapshotPaths';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const A = 'atlas-vtt/assets';
const S = 'atlas-vtt/collections/source';
const LAIR = `${S}/scenes/Lair.atlasmap`;
/** Named as Atlas names what it writes for a look: only such a picture goes with its token. */
const WHOLE_NAME = lookPictureName('hag', 'webp');
const WHOLE = `${A}/${WHOLE_NAME}`;
const MOVED = `${A}/Witches/${WHOLE_NAME}`;
const LOOK: TokenLook = { art: { picture: WHOLE, scale: 1.1, x: 0, y: 0 }, effects: [{ picture: WHOLE, span: 2, at: 'front' }] };

const atlasmap = (tokens: Record<string, unknown>): string => JSON.stringify({
  version: 4,
  state: { schema: 'atlas-vtt', version: 4, background: null, grid: null, camera: { x: 0, y: 0, scale: 1 }, objects: { tokens, pins: {}, fog: {}, texts: {}, drawings: {}, walls: {}, lights: {} } },
}, null, 2);

interface Bench { vault: InMemoryApp; assets: AssetService }

async function bench(files: Record<string, string> = {}): Promise<Bench> {
  const vault = createInMemoryApp({ files });
  AssetService.resetInstance();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('source');
  await assets.createCollection('target');
  return { vault, assets };
}

/** A hag wearing her whole art, placed on Lair with a look of its own, and saved in an encounter. */
async function hag(b: Bench): Promise<TokenAsset> {
  await b.vault.app.vault.create(`${A}/hag.webp`, 'HAG');
  await b.vault.app.vault.create(WHOLE, 'WHOLE');
  const token = await b.assets.addTokenAsset({ name: 'Hag', imagePath: `${A}/hag.webp`, collection: 'source', tags: [], look: LOOK });
  await b.vault.app.vault.create(LAIR, atlasmap({ t1: { id: 't1', kind: 'character', x: 0, y: 0, imagePath: `${A}/hag.webp`, assetId: token.id, look: { over: { mask: WHOLE } } } }));
  const lair = await b.assets.addAsset({ type: 'scene', name: 'Lair', collection: 'source', tags: [], data: { mapPath: LAIR } });
  const saved = createSnapshot(JSON.parse(b.vault.files.get(LAIR)!) as never, 'snap1', 'Start', 1000);
  await b.vault.app.vault.create(`${sceneSnapshotFolder('source', lair.id)}/snap1.json`, JSON.stringify(saved));
  await b.assets.addAsset({ type: 'encounter', name: 'Coven', collection: 'source', tags: [], tokens: [{ id: token.id, name: 'Hag', imagePath: `${A}/hag.webp`, state: { kind: 'character', imagePath: `${A}/hag.webp`, look: LOOK } } as EncounterAsset['tokens'][number]] });
  return token;
}

type Saved = { state: { objects: { tokens: Record<string, { look?: TokenLook }> } } };
const placedLook = (b: Bench, path: string): TokenLook | undefined => (JSON.parse(b.vault.files.get(path)!) as Saved).state.objects.tokens.t1?.look;
const snapshotPath = (b: Bench): string => [...b.vault.files.keys()].find((path) => path.endsWith('/snap1.json'))!;
const snapshotLook = (b: Bench): TokenLook | undefined =>
  (JSON.parse(b.vault.files.get(snapshotPath(b))!) as Saved).state.objects.tokens.t1?.look;

beforeEach(() => { AssetService.resetInstance(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('a look\'s pictures follow a moved file', () => {
  it('on the library token, in the encounter, on the closed map and in its snapshot', async () => {
    const b = await bench();
    const token = await hag(b);

    await b.vault.app.vault.rename(b.vault.app.vault.getFileByPath(WHOLE)!, MOVED);
    await new FileReferenceService(b.vault.app).handleFilesMoved([{ from: WHOLE, to: MOVED }]);

    const look = ((await b.assets.getAssetById(token.id)) as TokenAsset).look;
    expect(look).toEqual({ art: { picture: MOVED, scale: 1.1, x: 0, y: 0 }, effects: [{ picture: MOVED, span: 2, at: 'front' }] });
    const encounter = (await b.assets.getAssets('source', 'encounter'))[0] as EncounterAsset;
    expect(encounter.tokens?.[0]?.state?.look?.art?.picture).toBe(MOVED);
    expect(placedLook(b, LAIR)).toEqual({ over: { mask: MOVED } });
    expect(snapshotLook(b)).toEqual({ over: { mask: MOVED } });
  });
});

describe('deleting a token whose look names pictures', () => {
  it('keeps them while its placed tokens stay on the art another token shows, and they take its look on', async () => {
    const b = await bench();
    const token = await hag(b);
    await b.assets.addTokenAsset({ name: 'Twin', imagePath: `${A}/hag.webp`, collection: 'source', tags: [] });

    await b.assets.deleteAsset(token.id);

    expect(b.vault.files.has(WHOLE)).toBe(true);
    expect(placedLook(b, LAIR)).toEqual({ ...LOOK, over: { mask: WHOLE } });
  });

  it('trashes them with the art when nothing that stays shows them', async () => {
    const b = await bench();
    const token = await hag(b);
    // The scene goes first: its placed token named the whole art as its own mask.
    await b.assets.deleteAsset((await b.assets.getAssets('source', 'scene'))[0]!.id);
    await b.assets.deleteAsset((await b.assets.getAssets('source', 'encounter'))[0]!.id);

    await b.assets.deleteAsset(token.id);

    expect(b.vault.files.has(WHOLE)).toBe(false);
  });

  it('keeps one an encounter that stays still shows', async () => {
    const b = await bench();
    const token = await hag(b);
    await b.assets.deleteAsset((await b.assets.getAssets('source', 'scene'))[0]!.id);
    // An encounter saved from a map carries the look; this one's token shows art that stays.
    await b.vault.app.vault.create(`${A}/crone.webp`, 'CRONE');
    const coven = (await b.assets.getAssets('source', 'encounter'))[0] as EncounterAsset;
    await b.assets.updateAsset(coven.id, { tokens: [{ ...coven.tokens![0]!, id: 'placed-crone', imagePath: `${A}/crone.webp` }] });

    await b.assets.deleteAsset(token.id);

    expect(b.vault.files.has(WHOLE)).toBe(true);
  });
});

describe('the vault check', () => {
  it('never takes a look\'s picture in a collection\'s tokens folder in as a token of its own', async () => {
    const whole = `${S}/tokens/hag-whole.webp`;
    const b = await bench();
    await b.vault.app.vault.create(`${S}/tokens/hag.webp`, 'HAG');
    await b.vault.app.vault.create(whole, 'WHOLE');
    await b.assets.addTokenAsset({ name: 'Hag', imagePath: `${S}/tokens/hag.webp`, collection: 'source', tags: [], look: { art: { picture: whole, scale: 1, x: 0, y: 0 } } });

    await b.assets.reconcileWithVault();

    expect((await b.assets.getAssets(undefined, 'token')).map((token) => token.imagePath)).toEqual([`${S}/tokens/hag.webp`]);
  });

  it('never takes a ring\'s picture in as a token', async () => {
    const b = await bench({ 'atlas-vtt/rings/ring_1_a.json': JSON.stringify({ id: 'ring_1_a', picture: 'ring_1_a-bone.webp' }), 'atlas-vtt/rings/ring_1_a-bone.webp': 'BONE' });
    await b.assets.reconcileWithVault();
    expect(await b.assets.getAssets(undefined, 'token')).toEqual([]);
  });
});

describe('copying a scene to another collection', () => {
  it('takes the pictures its placed tokens\' looks name along, and the copy names them', async () => {
    const b = await bench();
    await hag(b);
    const lair = (await b.assets.getAssets('source', 'scene'))[0]!;
    const own = `${S}/files/scar.webp`;
    await b.vault.app.vault.create(own, 'SCAR');
    b.vault.files.set(LAIR, atlasmap({ t1: { id: 't1', kind: 'character', x: 0, y: 0, imagePath: `${A}/hag.webp`, look: { over: { mask: own } } } }));

    const [copy] = (await transferAssets(b.vault.app, b.assets, { assetIds: [lair.id], targetCollectionId: 'target', mode: 'copy' })).assets;

    const copied = (copy as { data: { mapPath: string } }).data.mapPath;
    expect(placedLook(b, copied)).toEqual({ over: { mask: 'atlas-vtt/collections/target/files/scar.webp' } });
    expect(b.vault.files.get('atlas-vtt/collections/target/files/scar.webp')).toBe('SCAR');
  });
});

describe('ring files moved by hand', () => {
  const FOLDER = 'atlas-vtt/rings';
  const ring = JSON.stringify({ format: 1, id: 'ring_1_a', name: 'Bone', picture: 'bone.webp', background: 'bone.webp', opening: { x: 0, y: 0, radius: 0.7 }, span: 1, colouring: 'recolour' }, null, 2);
  const libraries: RingLibrary[] = [];
  afterEach(() => { for (const library of libraries.splice(0)) library.destroy(); });

  async function rings(): Promise<{ library: RingLibrary; vault: InMemoryApp }> {
    const vault = createInMemoryApp({ files: { [`${FOLDER}/ring_1_a.json`]: ring, [`${FOLDER}/bone.webp`]: 'BONE' } });
    const library = RingLibrary.forApp(vault.app);
    libraries.push(library);
    await library.load();
    return { library, vault };
  }

  it('keeps a ring\'s picture renamed beside it, in every field that named it', async () => {
    const { library, vault } = await rings();
    await vault.app.vault.rename(vault.app.vault.getFileByPath(`${FOLDER}/bone.webp`)!, `${FOLDER}/Bone ring.webp`);
    vault.emit('rename', new TFile(`${FOLDER}/Bone ring.webp`), `${FOLDER}/bone.webp`);
    await library.flush();

    expect(library.get('ring_1_a')?.ring).toMatchObject({ picture: 'Bone ring.webp', background: 'Bone ring.webp' });
    expect(JSON.parse(vault.files.get(`${FOLDER}/ring_1_a.json`)!)).toMatchObject({ picture: 'Bone ring.webp', background: 'Bone ring.webp' });
  });

  it('lets go of a ring whose picture moved out of the folder, and of one whose file did', async () => {
    const { library, vault } = await rings();
    await vault.app.vault.rename(vault.app.vault.getFileByPath(`${FOLDER}/bone.webp`)!, 'Art/bone.webp');
    vault.emit('rename', new TFile('Art/bone.webp'), `${FOLDER}/bone.webp`);
    expect(library.get('ring_1_a')).toBeNull();
    expect(JSON.parse(vault.files.get(`${FOLDER}/ring_1_a.json`)!)).toMatchObject({ picture: 'bone.webp' });

    await vault.app.vault.rename(vault.app.vault.getFileByPath('Art/bone.webp')!, `${FOLDER}/bone.webp`);
    vault.emit('rename', new TFile(`${FOLDER}/bone.webp`), 'Art/bone.webp');
    expect(library.get('ring_1_a')).not.toBeNull();

    await vault.app.vault.rename(vault.app.vault.getFileByPath(`${FOLDER}/ring_1_a.json`)!, 'Art/ring_1_a.json');
    vault.emit('rename', new TFile('Art/ring_1_a.json'), `${FOLDER}/ring_1_a.json`);
    expect(library.get('ring_1_a')).toBeNull();
  });

  it('keeps a ring whose file was renamed inside the folder', async () => {
    const { library, vault } = await rings();
    await vault.app.vault.rename(vault.app.vault.getFileByPath(`${FOLDER}/ring_1_a.json`)!, `${FOLDER}/Bone.json`);
    vault.emit('rename', new TFile(`${FOLDER}/Bone.json`), `${FOLDER}/ring_1_a.json`);
    expect(library.get('ring_1_a')?.ring.name).toBe('Bone');
  });
});
