// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { planCollectionDelete } from '../../src/app/services/assetDelete';
import { transferAssets } from '../../src/app/services/assetTransfer/assetTransfer';
import { confirmAction } from '../../src/app/ui/confirmDialog';
import TagManager from '../../src/app/packages/components/asset-manager/TagManager';
import { useTagsAndCollections } from '../../src/app/packages/components/asset-manager/hooks/useTagsAndCollections';
import { createInMemoryApp, interceptWrites, type InMemoryApp } from '../mocks/inMemoryVault';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/react/components/AtlasToast', () => ({ showAtlasToast: toast }));
vi.mock('../../src/app/ui/confirmDialog', () => ({ confirmAction: vi.fn(async () => true) }));

const WOLF = 'atlas-vtt/assets/wolf.webp';
const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const BAT = 'atlas-vtt/assets/bat.webp';
const CAVE = 'Maps/Cave.atlasmap';
const LAIR = 'atlas-vtt/collections/Fen/scenes/Lair.atlasmap';
const NO_TAGS = { tokens: [], maps: [], books: [] };
const COLLECTIONS = [{ id: 'Default', name: 'Default' }, { id: 'Fen', name: 'Fen' }, { id: 'Moor', name: 'Moor' }];

const placed = (id: string, imagePath: string): Record<string, unknown> => ({ id, kind: 'character', x: 0, y: 0, imagePath, name: id });

const sceneFile = (tokens: Record<string, Record<string, unknown>>): string => JSON.stringify({
  version: 4,
  state: {
    schema: 'atlas-vtt', version: 4, background: null, grid: null, camera: { x: 0, y: 0, scale: 1 },
    objects: { tokens, pins: {}, fog: {}, texts: {}, drawings: {}, walls: {}, lights: {} },
  },
});

let vault: InMemoryApp;
let assets: AssetService;
const reloadCollections = vi.fn(async () => undefined);

beforeEach(async () => {
  vi.mocked(confirmAction).mockClear();
  toast.mockClear();
  reloadCollections.mockClear();
  vault = createInMemoryApp({ files: { [WOLF]: 'WOLF', [GOBLIN]: 'GOBLIN', [BAT]: 'BAT', [CAVE]: sceneFile({ wolf: placed('wolf', WOLF) }) } });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.addAsset({ type: 'scene', name: 'Cave', collection: AssetService.defaultCollectionId(), tags: [], data: { mapPath: CAVE } });
  await assets.createCollection('Fen');
  await assets.createCollection('Moor');
});
afterEach(cleanup);

/** The Manage dialog's Collections tab, wired as the asset manager wires it. */
function Manager(): React.JSX.Element {
  const manage = useTagsAndCollections(vault.app, assets, 'Default', NO_TAGS, () => undefined, reloadCollections, async () => undefined);
  return (
    <TagManager
      isOpen
      onClose={() => undefined}
      tags={NO_TAGS}
      initialTab="tokens"
      collections={COLLECTIONS}
      onCreateTag={() => undefined}
      onCreateCollection={() => undefined}
      onUpdateTag={() => undefined}
      onUpdateCollection={() => undefined}
      onDeleteTag={manage.handleDeleteTag}
      onDeleteCollections={manage.handleDeleteCollections}
    />
  );
}

/** Selects `names` on the Collections tab and presses the footer's Delete. */
function pressDelete(...names: string[]): void {
  render(<Manager />);
  fireEvent.click(screen.getByText('Collections'));
  for (const name of names) fireEvent.click(screen.getByText(name).closest('.atlas-item-row')!.querySelector('input')!);
  fireEvent.click(screen.getByText('Delete selected'));
}

/** Deletes `names` as the Manage dialog does once the GM confirms. */
async function deleteCollections(...names: string[]): Promise<void> {
  pressDelete(...names);
  await waitFor(() => expect(screen.queryByText('Delete selected')).toBeNull());
}

const confirmation = (): unknown => vi.mocked(confirmAction).mock.lastCall![0];
const message = (): string[] => [vi.mocked(confirmAction).mock.lastCall![0].message].flat();

const placedImages = (path: string): string[] => {
  const tokens = (JSON.parse(vault.files.get(path)!) as { state: { objects: { tokens: Record<string, { imagePath: string }> } } }).state.objects.tokens;
  return Object.values(tokens).map((placement) => placement.imagePath).sort();
};

const token = (name: string, imagePath: string, collection: string): Promise<Asset> =>
  assets.addTokenAsset({ name, imagePath, collection, tags: [] });
const encounter = (name: string, collection: string, tokens: Asset[]): Promise<Asset> => assets.createEncounter({
  name, collection, tags: [], data: {},
  tokens: tokens.map((t) => ({ id: t.id, name: t.name, imagePath: t.type === 'token' ? t.imagePath : '', size: 1 })),
});
const inIndex = async (asset: Asset): Promise<boolean> => (await assets.getAssetById(asset.id)) !== null;

const TO_TRASH = 'Every scene, map, token and encounter in it moves to the trash.';
const TO_TRASH_MANY = 'Every scene, map, token and encounter in them moves to the trash.';
const ON_CAVE = 'Placed on 1 map: “Cave”. Those tokens will be removed from the map.';

it('takes the placements of its tokens out of the scenes that stay', async () => {
  const wolf = await token('Wolf', WOLF, 'Fen');

  await deleteCollections('Fen');

  expect(message()).toEqual([TO_TRASH, ON_CAVE]);
  expect(await inIndex(wolf)).toBe(false);
  expect(vault.files.has(WOLF)).toBe(false);
  expect(placedImages(CAVE)).toEqual([]);
});

it('asks as it always did when its tokens are used nowhere else', async () => {
  const bat = await token('Bat', BAT, 'Fen');

  await deleteCollections('Fen');

  expect(confirmation()).toEqual({ title: 'Delete collection "Fen"?', message: [TO_TRASH], confirmLabel: 'Delete', destructive: true });
  expect(await inIndex(bat)).toBe(false);
  expect(placedImages(CAVE)).toEqual([WOLF]);
});

it('keeps art a token of a collection that stays shows, and its placements', async () => {
  await token('Wolf', WOLF, 'Fen');
  const direWolf = await token('Dire wolf', WOLF, 'Default');

  await deleteCollections('Fen');

  expect(message()).toEqual([TO_TRASH]);
  expect(await inIndex(direWolf)).toBe(true);
  expect(vault.files.has(WOLF)).toBe(true);
  expect(placedImages(CAVE)).toEqual([WOLF]);
});

it('judges art two deleted collections share once, under one confirmation', async () => {
  await token('Wolf', WOLF, 'Fen');
  await token('Grey wolf', WOLF, 'Moor');

  await deleteCollections('Fen', 'Moor');

  expect(confirmAction).toHaveBeenCalledOnce();
  expect(confirmation()).toMatchObject({ title: 'Delete 2 collections?', message: [TO_TRASH_MANY, ON_CAVE] });
  expect((await assets.getCollections()).map((collection) => collection.id)).toEqual(['Default']);
  expect(vault.files.has(WOLF)).toBe(false);
  expect(placedImages(CAVE)).toEqual([]);
});

it('names only the encounters outside it: those that lose tokens and those left empty', async () => {
  const goblin = await token('Goblin', GOBLIN, 'Default');
  const wolf = await token('Wolf', WOLF, 'Fen');
  const camp = await encounter('Camp', 'Default', [goblin, wolf]);
  const ambush = await encounter('Ambush', 'Default', [wolf]);
  await encounter('Den', 'Fen', [wolf]);

  await deleteCollections('Fen');

  expect(message()).toEqual([
    TO_TRASH,
    'Used in 1 encounter: “Camp”. The token will be removed from it.',
    '“Ambush” would be left empty and will be deleted too.',
    ON_CAVE,
  ]);
  const stayed = await assets.getAssetById(camp.id);
  expect(stayed?.type === 'encounter' ? stayed.tokens.map((ref) => ref.id) : []).toEqual([goblin.id]);
  expect(await inIndex(ambush)).toBe(false);
});

it('leaves a scene of its own whole, so that it comes back whole from the trash', async () => {
  await token('Wolf', WOLF, 'Fen');
  await vault.app.vault.create(LAIR, sceneFile({ wolf: placed('wolf', WOLF) }));
  await assets.addAsset({ type: 'scene', name: 'Lair', collection: 'Fen', tags: [], data: { mapPath: LAIR } });

  await deleteCollections('Fen');

  expect(message()).toEqual([TO_TRASH, ON_CAVE]);
  expect(vi.mocked(vault.app.vault.process).mock.calls.map(([file]) => file.path)).toEqual([CAVE]);
  expect(vault.files.has(LAIR)).toBe(false);
});

it('deletes what the collection holds when the delete runs: a token moved out while the confirmation was open stays', async () => {
  const wolf = await token('Wolf', WOLF, 'Fen');
  const bat = await token('Bat', BAT, 'Fen');
  vi.mocked(confirmAction).mockImplementationOnce(async () => {
    await transferAssets(vault.app, assets, { assetIds: [wolf.id], targetCollectionId: 'Moor', mode: 'move' });
    return true;
  });

  await deleteCollections('Fen');

  expect(await assets.getAssetById(wolf.id)).toMatchObject({ collection: 'Moor' });
  expect(vault.files.has(WOLF)).toBe(true);
  expect(placedImages(CAVE)).toEqual([WOLF]);
  expect(await inIndex(bat)).toBe(false);
});

it('takes a token moved in while the confirmation was open out of the scenes that stay, as it goes', async () => {
  await token('Bat', BAT, 'Fen');
  const wolf = await token('Wolf', WOLF, 'Moor');
  vi.mocked(confirmAction).mockImplementationOnce(async () => {
    await transferAssets(vault.app, assets, { assetIds: [wolf.id], targetCollectionId: 'Fen', mode: 'move' });
    return true;
  });

  await deleteCollections('Fen');

  expect(await inIndex(wolf)).toBe(false);
  expect(vault.files.has(WOLF)).toBe(false);
  expect(placedImages(CAVE)).toEqual([]);
});

it('deletes nothing of a collection that became the default one while the confirmation was open', async () => {
  const wolf = await token('Wolf', WOLF, 'Fen');
  vi.mocked(confirmAction).mockImplementationOnce(async () => {
    // A sync took the default collection's folder away: the oldest collection takes over.
    for (const path of [...vault.folders]) if (path.startsWith('atlas-vtt/collections/Default')) vault.folders.delete(path);
    await assets.reconcileWithVault();
    return true;
  });

  await deleteCollections('Fen');

  expect(assets.getDefaultCollectionId()).toBe('Fen');
  expect(await assets.getAssetById(wolf.id)).toMatchObject({ collection: 'Fen' });
  expect(vault.files.has(WOLF)).toBe(true);
  expect(placedImages(CAVE)).toEqual([WOLF]);
});

it('changes nothing when the GM does not confirm', async () => {
  const wolf = await token('Wolf', WOLF, 'Fen');
  vi.mocked(confirmAction).mockResolvedValueOnce(false);

  pressDelete('Fen');

  await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
  expect(await inIndex(wolf)).toBe(true);
  expect(placedImages(CAVE)).toEqual([WOLF]);
  expect(screen.getByText('Delete selected')).toBeTruthy();
});

it('never deletes the default collection', async () => {
  const goblin = await token('Goblin', GOBLIN, 'Default');

  pressDelete('Default');

  await waitFor(() => expect(toast).toHaveBeenCalledWith('The default collection cannot be deleted'));
  expect(confirmAction).not.toHaveBeenCalled();
  expect(await inIndex(goblin)).toBe(true);
});

it('plans nothing of the default collection, whoever asks', async () => {
  await token('Wolf', WOLF, 'Default');

  const plan = await planCollectionDelete(vault.app, assets, ['Default']);

  expect(plan.asked).toEqual([]);
  expect(plan.scenes).toEqual([]);
});

it('tells the GM when a folder could not be trashed, and carries out the rest of the delete', async () => {
  await token('Wolf', WOLF, 'Fen');
  await token('Bat', BAT, 'Moor');
  const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
  vault.app.fileManager.trashFile = vi.fn(async (file) => {
    if (file.path === 'atlas-vtt/collections/Fen') throw new Error('EBUSY: resource busy or locked');
    await trash(file);
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  await deleteCollections('Fen', 'Moor');

  expect(toast).toHaveBeenCalledWith('Could not delete the collections');
  expect((await assets.getCollections()).map((collection) => collection.id)).toEqual(['Default']);
  expect([vault.folders.has('atlas-vtt/collections/Fen'), vault.folders.has('atlas-vtt/collections/Moor')]).toEqual([true, false]);
  expect([vault.files.has(WOLF), vault.files.has(BAT)]).toEqual([false, false]);
  expect(placedImages(CAVE)).toEqual([]);
  expect(reloadCollections).toHaveBeenCalledOnce();
});

it('shows the collections as they are after a delete that failed', async () => {
  await token('Wolf', WOLF, 'Fen');
  interceptWrites(vault.app.vault.adapter, 'write', (path) => {
    if (path.endsWith('assets-metadata.json')) throw new Error('EACCES: permission denied');
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  await deleteCollections('Fen');

  expect(toast).toHaveBeenCalledWith('Could not delete the collection');
  expect(reloadCollections).toHaveBeenCalledOnce();
});
