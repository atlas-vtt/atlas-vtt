import { beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, planAssetDelete } from '../../src/app/services/assetDelete';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';
import { TokenLookResolver } from '../../src/app/services/tokenLooks/TokenLookResolver';
import { shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import type { TokenLook } from '../../src/app/tokenLooks/lookTypes';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';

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

  describe('where another library token keeps the art, one picture for several variants', () => {
    type Scene = { state: { objects: { tokens: Record<string, Record<string, unknown>> } } };
    /** The orc variants, `first` before `second` in the index, and the cave placing one of the first by id and one from before tokens named theirs. */
    async function variants(first: { look?: TokenLook; showRing?: boolean }, second: { look?: TokenLook }) {
      const orc1 = await assets.addTokenAsset({ name: 'Orc', imagePath: ORC, collection: 'fen', tags: [], ...first });
      await assets.addTokenAsset({ name: 'Orc archer', imagePath: ORC, collection: 'fen', tags: [], ...second });
      const scene = JSON.parse(cave) as Scene;
      scene.state.objects.tokens.byId = { ...placed('byId', ORC), assetId: orc1.id };
      scene.state.objects.tokens.old = placed('old', ORC);
      vault.files.set(CAVE, JSON.stringify(scene));
      const resolver = new TokenLookResolver({
        libraryTokens: () => assets.loadedTokenAssets(), onLibraryChange: (listener) => assets.onIndexChanged(listener),
        ring: shownBuiltInRing, onRingsChange: () => () => undefined,
        defaultRing: () => 'atlas:iron', onDefaultRingChange: () => () => undefined, vaultUrl: () => null,
      });
      const shown = (): Record<string, ShownLook> => {
        const { tokens } = (JSON.parse(vault.files.get(CAVE)!) as Scene).state.objects;
        return { byId: resolver.shownLook(tokens.byId as never), old: resolver.shownLook(tokens.old as never) };
      };
      return { orc1, shown };
    }

    it('shows its placements after the delete what they showed before, none of the other variant\'s look', async () => {
      const { orc1, shown } = await variants({ look: { colour: '#aa0000' } }, { look: { ring: 'atlas:oak', background: { colour: '#000000' } } });
      const before = shown();
      await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [orc1.id]));
      expect(shown()).toEqual(before);
      expect(shown().byId).toMatchObject({ ring: { id: 'atlas:iron' }, colour: '#aa0000', background: null });
    });

    it('keeps the ring of the deleted variant on placements from before tokens named theirs', async () => {
      const { orc1, shown } = await variants({ look: { ring: 'atlas:wood', colour: '#aa0000' } }, {});
      await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [orc1.id]));
      expect(shown().old.ring?.id).toBe('atlas:wood');
    });

    it('keeps no ring where the deleted variant was switched off before looks', async () => {
      const { orc1, shown } = await variants({ showRing: false }, { look: { ring: 'atlas:oak' } });
      const before = shown();
      await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [orc1.id]));
      expect(shown()).toEqual(before);
      expect([before.byId.ring, before.old.ring]).toEqual([null, null]);
    });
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
