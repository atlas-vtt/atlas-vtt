import { beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, planAssetDelete } from '../../src/app/services/assetDelete';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const ORC = 'atlas-vtt/assets/orc.webp';
const WOLF = 'atlas-vtt/assets/wolf.webp';
const CAVE = 'Maps/Cave.atlasmap';

const placed = (id: string, imagePath: string): Record<string, unknown> => ({ id, kind: 'character', x: 0, y: 0, imagePath, name: id });

const cave = JSON.stringify({
  version: 4,
  state: {
    schema: 'atlas-vtt', version: 4, background: null, grid: null, camera: { x: 0, y: 0, scale: 1 },
    objects: { tokens: { chief: placed('chief', ORC), wolf: placed('wolf', WOLF) }, pins: {}, fog: {}, texts: {}, drawings: {}, walls: {}, lights: {} },
  },
});

describe('what deleting tokens does to the maps that place their art', () => {
  let vault: InMemoryApp;
  let assets: AssetService;

  beforeEach(async () => {
    vault = createInMemoryApp({ files: { [ORC]: 'ORC', [WOLF]: 'WOLF', [CAVE]: cave } });
    AssetService.resetInstance();
    assets = AssetService.getInstance(vault.app);
    await assets.initialize();
    await assets.createCollection('fen');
  });

  const token = (name: string, imagePath: string): Promise<Asset> => assets.addTokenAsset({ name, imagePath, collection: 'fen', tags: [] });
  const placedImages = (): string[] => {
    const tokens = (JSON.parse(vault.files.get(CAVE)!) as { state: { objects: { tokens: Record<string, { imagePath: string }> } } }).state.objects.tokens;
    return Object.values(tokens).map((placement) => placement.imagePath).sort();
  };

  it('keeps the placements of art another token still shows', async () => {
    const orc = await token('Orc', ORC);
    await token('Orc chief', ORC);

    const plan = await planAssetDelete(vault.app, assets, [orc.id]);
    await carryOutAssetDelete(vault.app, assets, plan);

    expect(plan.scenes).toEqual([]);
    expect(placedImages()).toEqual([ORC, WOLF]);
  });

  it('writes a deleted token\'s look onto its placements that stay, and leaves those of the token that keeps the art', async () => {
    const orc = await token('Orc', ORC);
    const chief = await token('Orc chief', ORC);
    await assets.updateAsset(orc.id, { look: { ring: 'ring_fire', colour: '#aa0000' } });
    const scene = JSON.parse(cave) as { state: { objects: { tokens: Record<string, Record<string, unknown>> } } };
    Object.assign(scene.state.objects.tokens.chief!, { assetId: orc.id, look: { colour: '#0000aa' } });
    scene.state.objects.tokens.second = { ...placed('second', ORC), assetId: chief.id };
    vault.files.set(CAVE, JSON.stringify(scene));

    await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [orc.id]));

    const { tokens } = (JSON.parse(vault.files.get(CAVE)!) as typeof scene).state.objects;
    expect(tokens.chief).toMatchObject({ look: { ring: 'ring_fire', colour: '#0000aa' }, showRing: true });
    expect(tokens.second).not.toHaveProperty('look');
    expect(tokens.wolf).not.toHaveProperty('look');
  });

  it('removes the placements of art no token keeps', async () => {
    const wolf = await token('Wolf', WOLF);
    await token('Orc', ORC);

    const plan = await planAssetDelete(vault.app, assets, [wolf.id]);
    await carryOutAssetDelete(vault.app, assets, plan);

    expect(plan.scenes.map((map) => map.path)).toEqual([CAVE]);
    expect(placedImages()).toEqual([ORC]);
  });

  it('keeps art a token added while the confirmation was open shows: the delete asks again of the index as it is then', async () => {
    const wolf = await token('Wolf', WOLF);

    const plan = await planAssetDelete(vault.app, assets, [wolf.id]);
    const twin = await token('Wolf twin', WOLF);
    await carryOutAssetDelete(vault.app, assets, plan);

    expect(plan.trashedArt.map((asset) => asset.id)).toEqual([wolf.id]);
    expect(vault.files.has(WOLF)).toBe(true);
    expect((await assets.getAssets()).map((asset) => asset.id)).toEqual([twin.id]);
  });

  it('removes the placements of art every token showing it leaves with', async () => {
    const orc = await token('Orc', ORC);
    const chief = await token('Orc chief', ORC);

    const plan = await planAssetDelete(vault.app, assets, [orc.id, chief.id]);
    await carryOutAssetDelete(vault.app, assets, plan);

    expect(placedImages()).toEqual([WOLF]);
  });

  it('deletes what is no token while an encounter holds a reference it cannot read', async () => {
    const orc = await token('Orc', ORC);
    const ambush = await assets.createEncounter({ name: 'Ambush', collection: 'fen', tags: [], tokens: [{ id: orc.id, name: orc.name, imagePath: ORC, size: 1 }], data: {} });
    const lair = await assets.createEncounter({ name: 'Lair', collection: 'fen', tags: [], tokens: [], data: {} });
    // As a hand-edited or half-synced record holds it.
    (ambush.tokens as unknown[]).unshift(null);

    const plan = await planAssetDelete(vault.app, assets, [lair.id]);
    await carryOutAssetDelete(vault.app, assets, plan);

    expect(plan.encounters).toEqual([]);
    expect((await assets.getAssets()).map((asset) => asset.id).sort()).toEqual([ambush.id, orc.id].sort());
  });
});
