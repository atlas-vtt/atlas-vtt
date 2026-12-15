// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { confirmAction } from '../../src/app/ui/confirmDialog';
import TagManager from '../../src/app/packages/components/asset-manager/TagManager';
import { useTagsAndCollections } from '../../src/app/packages/components/asset-manager/hooks/useTagsAndCollections';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/ui/confirmDialog', () => ({ confirmAction: vi.fn(async () => true) }));

const WOLF = 'atlas-vtt/assets/wolf.webp';
const CAVE = 'Maps/Cave.atlasmap';
const NO_TAGS = { tokens: [], maps: [] };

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

beforeEach(async () => {
  vi.mocked(confirmAction).mockClear();
  vault = createInMemoryApp({ files: { [WOLF]: 'WOLF', [CAVE]: sceneFile({ wolf: placed('wolf', WOLF) }) } });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.addAsset({ type: 'scene', name: 'Cave', collection: AssetService.defaultCollectionId(), tags: [], data: { mapPath: CAVE } });
  await assets.createCollection('Fen');
});
afterEach(cleanup);

/** The Manage dialog's Collections tab, wired as the asset manager wires it. */
function Manager(): React.JSX.Element {
  const manage = useTagsAndCollections(assets, 'Default', NO_TAGS, () => undefined, async () => undefined, async () => undefined);
  return (
    <TagManager
      isOpen
      onClose={() => undefined}
      tags={NO_TAGS}
      initialTab="tokens"
      collections={[{ id: 'Default', name: 'Default' }, { id: 'Fen', name: 'Fen' }]}
      onCreateTag={() => undefined}
      onCreateCollection={() => undefined}
      onUpdateTag={() => undefined}
      onUpdateCollection={() => undefined}
      onDeleteTag={manage.handleDeleteTag}
      onDeleteCollection={manage.handleDeleteCollection}
    />
  );
}

/** Selects `names` on the Collections tab and deletes them with the footer's button. */
async function deleteCollections(...names: string[]): Promise<void> {
  render(<Manager />);
  fireEvent.click(screen.getByText('Collections'));
  for (const name of names) fireEvent.click(screen.getByText(name).closest('.atlas-item-row')!.querySelector('input')!);
  fireEvent.click(screen.getByText('Delete selected'));
  await waitFor(() => expect(screen.queryByText('Delete selected')).toBeNull());
}

const placedImages = (path: string): string[] => {
  const tokens = (JSON.parse(vault.files.get(path)!) as { state: { objects: { tokens: Record<string, { imagePath: string }> } } }).state.objects.tokens;
  return Object.values(tokens).map((placement) => placement.imagePath).sort();
};

it('takes the placements of its tokens out of the scenes that stay', async () => {
  const wolf = await assets.addTokenAsset({ name: 'Wolf', imagePath: WOLF, collection: 'Fen', tags: [] });

  await deleteCollections('Fen');

  expect(await assets.getAssetById(wolf.id)).toBeNull();
  expect(vault.files.has(WOLF)).toBe(false);
  expect(placedImages(CAVE)).toEqual([]);
});
