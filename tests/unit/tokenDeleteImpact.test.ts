import { beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { applyTokenDeleteImpact, findTokenDeleteImpact } from '../../src/app/packages/components/asset-manager/utils/tokenDeleteImpact';
import type { TokenAsset } from '../../src/app/packages/components/asset-manager/types';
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

const card = (asset: Asset): TokenAsset => ({
  id: asset.id, name: asset.name, type: 'tokens', tags: [], folderId: null, modifiedAt: 0, imageUrl: '',
  imagePath: asset.type === 'token' ? asset.imagePath : '',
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

    const impact = await findTokenDeleteImpact(vault.app, assets, [card(orc)]);
    await applyTokenDeleteImpact(vault.app, impact);

    expect(impact.maps).toEqual([]);
    expect(placedImages()).toEqual([ORC, WOLF]);
  });

  it('removes the placements of art no token keeps', async () => {
    const wolf = await token('Wolf', WOLF);
    await token('Orc', ORC);

    const impact = await findTokenDeleteImpact(vault.app, assets, [card(wolf)]);
    await applyTokenDeleteImpact(vault.app, impact);

    expect(impact.maps.map((map) => map.path)).toEqual([CAVE]);
    expect(placedImages()).toEqual([ORC]);
  });

  it('removes the placements of art every token showing it leaves with', async () => {
    const orc = await token('Orc', ORC);
    const chief = await token('Orc chief', ORC);

    const impact = await findTokenDeleteImpact(vault.app, assets, [card(orc), card(chief)]);
    await applyTokenDeleteImpact(vault.app, impact);

    expect(placedImages()).toEqual([WOLF]);
  });
});
