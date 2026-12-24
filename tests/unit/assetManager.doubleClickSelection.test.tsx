// @vitest-environment jsdom
import React, { useRef } from 'react';
import type { App } from 'obsidian';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { AssetCard } from '../../src/app/packages/components/asset-manager/components/AssetCard';
import { useAssetCardHandlers } from '../../src/app/packages/components/asset-manager/hooks/useAssetCardHandlers';
import { useSelectionHandlers, type VisibleIds } from '../../src/app/packages/components/asset-manager/hooks/useSelectionHandlers';
import type { OpenAsset } from '../../src/app/packages/components/asset-manager/hooks/useOpenAsset';
import type { SceneAsset } from '../../src/app/packages/components/asset-manager/types';

afterEach(cleanup);

const scene = (id: string): SceneAsset => ({ id, name: id, type: 'scenes', imageUrl: '', modifiedAt: 0 });
const SCENES = [scene('Crypt'), scene('Keep'), scene('Tower')];

function Grid({ openAsset }: { openAsset: OpenAsset }): React.JSX.Element {
  const visible = useRef<VisibleIds>({ assets: SCENES.map((asset) => asset.id), folders: [] });
  const sel = useSelectionHandlers(visible, [], 'scenes', true, { current: null });
  const handlers = useAssetCardHandlers({
    app: {} as App, openAsset, selectedAssetIds: sel.selectedAssetIds, setDraggedItems: vi.fn(),
    onAssetSelect: sel.handleAssetSelect, onAssetContextMenu: vi.fn(), onAssetDelete: vi.fn(),
    onSpawnCountChange: vi.fn(), onArtNeeded: vi.fn(), onLinkStatblock: vi.fn(),
  });
  return (
    <TooltipProvider>
      {SCENES.map((asset) => (
        <AssetCard key={asset.id} asset={asset} isSelected={sel.selectedAssetIds.includes(asset.id)} isDragging={false} spawnCount={1} {...handlers} />
      ))}
    </TooltipProvider>
  );
}

const card = (name: string): HTMLElement => screen.getByRole('option', { name });
const selected = (): string[] => screen.getAllByRole('option').filter((option) => option.getAttribute('aria-selected') === 'true').map((option) => option.dataset.assetId ?? '');

/** What a pointer sends for a double-click: two clicks counting up, then the dblclick. */
function doubleClick(target: HTMLElement): void {
  fireEvent.click(target, { detail: 1 });
  fireEvent.click(target, { detail: 2 });
  fireEvent.doubleClick(target, { detail: 2 });
}

function selectKeepAndTower(): void {
  fireEvent.click(card('Keep'), { detail: 1, ctrlKey: true });
  fireEvent.click(card('Tower'), { detail: 1, ctrlKey: true });
}

it('opens the whole selection when one of several selected scenes is double-clicked, that one in front', () => {
  const openAsset = vi.fn<OpenAsset>(async () => {});
  render(<Grid openAsset={openAsset} />);
  selectKeepAndTower();

  doubleClick(card('Tower'));

  expect(openAsset).toHaveBeenCalledTimes(1);
  expect(openAsset).toHaveBeenCalledWith(SCENES[2], 1, ['Keep', 'Tower'], true);
});

it('opens the scene alone when it was not part of the selection', () => {
  const openAsset = vi.fn<OpenAsset>(async () => {});
  render(<Grid openAsset={openAsset} />);
  selectKeepAndTower();

  doubleClick(card('Crypt'));

  expect(openAsset).toHaveBeenCalledWith(SCENES[0], 1, ['Crypt'], true);
});

it('still narrows the selection to the card a plain click lands on', () => {
  render(<Grid openAsset={vi.fn<OpenAsset>(async () => {})} />);
  selectKeepAndTower();
  expect(selected()).toEqual(['Keep', 'Tower']);

  fireEvent.click(card('Tower'), { detail: 1 });

  expect(selected()).toEqual(['Tower']);
});

it('opens only the selection of the moment when Enter follows a narrowing click', () => {
  const openAsset = vi.fn<OpenAsset>(async () => {});
  render(<Grid openAsset={openAsset} />);
  selectKeepAndTower();
  fireEvent.click(card('Tower'), { detail: 1 });

  fireEvent.keyDown(card('Tower'), { key: 'Enter' });

  expect(openAsset).toHaveBeenCalledWith(SCENES[2], 1, ['Tower'], undefined);
});
