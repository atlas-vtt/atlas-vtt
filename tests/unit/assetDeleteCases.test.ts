import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { confirmAction } from '../../src/app/ui/confirmDialog';
import { formatServiceAsset } from '../../src/app/packages/components/asset-manager/utils/assetFormatters';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/ui/confirmDialog', () => ({
  confirmAction: vi.fn(async () => true),
}));

vi.mock('../../src/app/packages/components/asset-manager/utils/leavingFocus', () => ({
  planLeavingFocus: () => ({ restore: vi.fn(), afterLeaving: vi.fn() }),
}));

import { deleteAssets } from '../../src/app/packages/components/asset-manager/contextMenus/deleteAssetsEntry';

const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const ORC = 'atlas-vtt/assets/orc.webp';
const WOLF = 'atlas-vtt/assets/wolf.webp';
const CAVE = 'Maps/Cave.atlasmap';

const placed = (id: string, imagePath: string): Record<string, unknown> => ({ id, kind: 'character', x: 0, y: 0, imagePath, name: id });

const sceneFile = (tokens: Record<string, Record<string, unknown>>): string => JSON.stringify({
  version: 4,
  state: {
    schema: 'atlas-vtt', version: 4, background: null, grid: null, camera: { x: 0, y: 0, scale: 1 },
    objects: { tokens, pins: {}, fog: {}, texts: {}, drawings: {}, walls: {}, lights: {} },
  },
});

/** The line saying token art goes, whatever it counts: its count is C1's own case. */
const TOKEN_ART_LINE = /^The (token’s art file goes with it|art files of the \d+ tokens go with them)\.$/;

describe('deleting from the asset manager: what the confirmation announces and what goes', () => {
  let vault: InMemoryApp;
  let assets: AssetService;
  let collection: string;

  beforeEach(async () => {
    vi.mocked(confirmAction).mockClear();
    vault = createInMemoryApp({
      files: { [GOBLIN]: 'GOBLIN', [ORC]: 'ORC', [WOLF]: 'WOLF', [CAVE]: sceneFile({ chief: placed('chief', ORC), wolf: placed('wolf', WOLF) }) },
    });
    AssetService.resetInstance();
    assets = AssetService.getInstance(vault.app);
    await assets.initialize();
    collection = AssetService.defaultCollectionId();
  });

  const token = (name: string, imagePath: string, inCollection = collection): Promise<Asset> =>
    assets.addTokenAsset({ name, imagePath, collection: inCollection, tags: [] });
  const encounter = (name: string, tokens: Asset[]): Promise<Asset> => assets.createEncounter({
    name, collection, tags: [], data: {},
    tokens: tokens.map((t) => ({ id: t.id, name: t.name, imagePath: t.type === 'token' ? t.imagePath : '', size: 1 })),
  });
  const scene = async (name: string): Promise<{ asset: Asset; mapPath: string }> => {
    const mapPath = `atlas-vtt/collections/${collection}/scenes/${name}.atlasmap`;
    await vault.app.vault.create(mapPath, sceneFile({}));
    return { asset: await assets.addAsset({ type: 'scene', name, collection, tags: [], data: { mapPath } }), mapPath };
  };

  /** Deletes `chosen` as the menu's Delete does and hands back what its confirmation said. */
  const remove = async (chosen: Asset[]): Promise<{ title: string; message: string[]; list: string[] | undefined }> => {
    await deleteAssets(chosen.map((asset) => formatServiceAsset(asset as Parameters<typeof formatServiceAsset>[0], null, vault.app)), {
      app: vault.app,
      assetService: assets,
      setAssets: () => undefined,
      setSelectedAssetIds: () => undefined,
      deleteAssetsFromVault: async (cards) => { await assets.deleteAssets(cards.map((card) => card.id)); return true; },
      loadAssetsForActiveTab: async () => undefined,
    });
    const options = vi.mocked(confirmAction).mock.lastCall![0];
    return { title: options.title, message: [options.message].flat(), list: options.list };
  };

  const placedImages = (): string[] => {
    const tokens = (JSON.parse(vault.files.get(CAVE)!) as { state: { objects: { tokens: Record<string, { imagePath: string }> } } }).state.objects.tokens;
    return Object.values(tokens).map((placement) => placement.imagePath).sort();
  };
  const inIndex = async (asset: Asset): Promise<boolean> => (await assets.getAssetById(asset.id)) !== null;
  const tokenIdsOf = async (group: Asset): Promise<string[]> => {
    const stored = await assets.getAssetById(group.id);
    return stored?.type === 'encounter' ? stored.tokens.map((ref) => ref.id) : [];
  };
  const encounterFile = (group: Asset): string => `atlas-vtt/collections/${collection}/encounters/${group.id}.json`;

  it('one token alone: its art goes', async () => {
    const goblin = await token('Goblin', GOBLIN);

    const dialog = await remove([goblin]);

    expect(dialog).toEqual({ title: 'Delete “Goblin”?', message: ['It goes to the trash.', 'The token’s art file goes with it.'], list: undefined });
    expect(await inIndex(goblin)).toBe(false);
    expect(vault.files.has(GOBLIN)).toBe(false);
    expect(placedImages()).toEqual([ORC, WOLF]);
  });

  it('two tokens share one image, one goes: the art and its placements stay', async () => {
    const orc = await token('Orc', ORC);
    const chief = await token('Orc chief', ORC);

    const dialog = await remove([orc]);

    expect(dialog.title).toBe('Delete “Orc”?');
    expect(dialog.message.filter((line) => !TOKEN_ART_LINE.test(line))).toEqual(['It goes to the trash.']);
    expect(await inIndex(orc)).toBe(false);
    expect(await inIndex(chief)).toBe(true);
    expect(vault.files.has(ORC)).toBe(true);
    expect(placedImages()).toEqual([ORC, WOLF]);
  });

  it('two tokens share one image, both go: the art goes and so do its placements', async () => {
    const orc = await token('Orc', ORC);
    const chief = await token('Orc chief', ORC);

    const dialog = await remove([orc, chief]);

    expect(dialog).toEqual({
      title: 'Delete 2 items?',
      message: [
        'These 2 items go to the trash:',
        'The art files of the 2 tokens go with them.',
        'Placed on 1 map: “Cave”. Those tokens will be removed from the map.',
      ],
      list: ['Orc', 'Orc chief'],
    });
    expect(await inIndex(orc)).toBe(false);
    expect(await inIndex(chief)).toBe(false);
    expect(vault.files.has(ORC)).toBe(false);
    expect(placedImages()).toEqual([WOLF]);
  });

  it('a token placed in a closed scene file: its placements leave the file before its art goes', async () => {
    const wolf = await token('Wolf', WOLF);
    await token('Orc', ORC);
    const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
    let placedWhenArtWent: string[] = [];
    vault.app.fileManager.trashFile = vi.fn(async (file) => {
      if (file.path === WOLF) placedWhenArtWent = placedImages();
      await trash(file);
    });

    const dialog = await remove([wolf]);

    expect(dialog.message).toEqual([
      'It goes to the trash.',
      'The token’s art file goes with it.',
      'Placed on 1 map: “Cave”. Those tokens will be removed from the map.',
    ]);
    expect(vault.files.has(WOLF)).toBe(false);
    expect(placedWhenArtWent).toEqual([ORC]);
    expect(placedImages()).toEqual([ORC]);
  });

  it('a token in two encounters: it leaves both, and the one it empties goes', async () => {
    const goblin = await token('Goblin', GOBLIN);
    const wolf = await token('Wolf', WOLF);
    const ambush = await encounter('Ambush', [goblin]);
    const camp = await encounter('Camp', [goblin, wolf]);

    const dialog = await remove([goblin]);

    expect(dialog.message).toEqual([
      'It goes to the trash.',
      'The token’s art file goes with it.',
      'Used in 2 encounters: “Ambush”, “Camp”. The token will be removed from them.',
      '“Ambush” would be left empty and will be deleted too.',
    ]);
    expect(await inIndex(ambush)).toBe(false);
    expect(vault.files.has(encounterFile(ambush))).toBe(false);
    expect(await tokenIdsOf(camp)).toEqual([wolf.id]);
    expect(vault.files.has(GOBLIN)).toBe(false);
  });

  it('an encounter in the delete set itself is announced as the tokens leave it, and goes once', async () => {
    const goblin = await token('Goblin', GOBLIN);
    const wolf = await token('Wolf', WOLF);
    const ambush = await encounter('Ambush', [goblin]);
    const camp = await encounter('Camp', [goblin, wolf]);

    const dialog = await remove([goblin, ambush]);

    expect(dialog).toEqual({
      title: 'Delete 2 items?',
      message: [
        'These 2 items go to the trash:',
        'The token’s art file goes with it.',
        'Used in 2 encounters: “Ambush”, “Camp”. The token will be removed from them.',
        '“Ambush” would be left empty and will be deleted too.',
      ],
      list: ['Goblin', 'Ambush'],
    });
    expect(await inIndex(goblin)).toBe(false);
    expect(await inIndex(ambush)).toBe(false);
    expect(vault.files.has(encounterFile(ambush))).toBe(false);
    expect(await tokenIdsOf(camp)).toEqual([wolf.id]);
  });

  it('a scene goes with its map', async () => {
    const hall = await scene('Hall');

    const dialog = await remove([hall.asset]);

    expect(dialog).toEqual({ title: 'Delete “Hall”?', message: ['It goes to the trash.', 'The scene’s map file and snapshots go with it.'], list: undefined });
    expect(await inIndex(hall.asset)).toBe(false);
    expect(vault.files.has(hall.mapPath)).toBe(false);
  });

  it('a mixed batch: shared art stays, other art and its placements go, the scene takes its map', async () => {
    const orc = await token('Orc', ORC);
    const chief = await token('Orc chief', ORC);
    const wolf = await token('Wolf', WOLF);
    const hall = await scene('Hall');

    const dialog = await remove([orc, wolf, hall.asset]);

    expect(dialog.title).toBe('Delete 3 items?');
    expect(dialog.list).toEqual(['Orc', 'Wolf', 'Hall']);
    expect(dialog.message.filter((line) => !TOKEN_ART_LINE.test(line))).toEqual([
      'These 3 items go to the trash:',
      'The scene’s map file and snapshots go with it.',
      'Placed on 1 map: “Cave”. Those tokens will be removed from the map.',
    ]);
    expect(await inIndex(chief)).toBe(true);
    expect(vault.files.has(ORC)).toBe(true);
    expect(vault.files.has(WOLF)).toBe(false);
    expect(vault.files.has(hall.mapPath)).toBe(false);
    expect(placedImages()).toEqual([ORC]);
  });
});

describe('deleting a collection', () => {
  it('takes its tokens and their art and leaves their placements in scenes alone', async () => {
    const vault = createInMemoryApp({ files: { [WOLF]: 'WOLF', [CAVE]: sceneFile({ wolf: placed('wolf', WOLF) }) } });
    AssetService.resetInstance();
    const assets = AssetService.getInstance(vault.app);
    await assets.initialize();
    await assets.createCollection('fen');
    const wolf = await assets.addTokenAsset({ name: 'Wolf', imagePath: WOLF, collection: 'fen', tags: [] });

    await assets.deleteCollection('fen');

    expect(await assets.getAssetById(wolf.id)).toBeNull();
    expect(vault.files.has(WOLF)).toBe(false);
    expect(JSON.parse(vault.files.get(CAVE)!).state.objects.tokens).toEqual({ wolf: placed('wolf', WOLF) });
  });
});
