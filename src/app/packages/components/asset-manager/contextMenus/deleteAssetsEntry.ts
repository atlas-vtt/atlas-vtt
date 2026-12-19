import type * as React from 'react';
import type { App } from 'obsidian';
import type { ContextMenuEntry } from '../../../../react/components/context-menu/AtlasContextMenu';
import type { AnyAsset } from '../types';
import type { AssetService } from '../../../../services/AssetService';
import { confirmAction } from '../../../../ui/confirmDialog';
import { applyTokenDeleteImpact, findTokenDeleteImpact } from '../utils/tokenDeleteImpact';
import { deleteConfirmation } from '../utils/deleteConfirmation';
import { planLeavingFocus } from '../utils/leavingFocus';
import { showMove } from '../utils/optimisticMove';
import { formatHotkey } from '../../../../keyboard/mapHotkeys';
import { t } from '../../../../i18n';

export interface DeleteAssetsDeps {
  app: App;
  assetService: AssetService | null;
  setAssets: React.Dispatch<React.SetStateAction<AnyAsset[]>>;
  setSelectedAssetIds: React.Dispatch<React.SetStateAction<string[]>>;
  deleteAssetsFromVault: (assets: readonly { id: string; name: string }[]) => Promise<boolean>;
  loadAssetsForActiveTab: () => Promise<void>;
}

/** Deletes `assets` once the GM confirmed it, with what goes with them; the menu's Delete and the Delete key. */
export async function deleteAssets(assets: AnyAsset[], deps: DeleteAssetsDeps): Promise<void> {
  const impact = deps.assetService
    ? await findTokenDeleteImpact(deps.app, deps.assetService, assets)
    : null;
  const ids = assets.map((asset) => asset.id);
  const focus = planLeavingFocus(ids);
  const confirmed = await confirmAction(deleteConfirmation(assets, impact));
  if (!confirmed) {
    focus.restore();
    return;
  }

  const leaving = new Set(ids);
  const shown = showMove(deps.setAssets, ids, () => null);
  deps.setSelectedAssetIds((prev) => prev.filter((id) => !leaving.has(id)));
  focus.afterLeaving();

  let ok = false;
  try {
    if (impact && impact.maps.length > 0) await applyTokenDeleteImpact(deps.app, impact);
    ok = await deps.deleteAssetsFromVault(assets);
  } finally {
    if (!ok) shown.restore(ids);
    await deps.loadAssetsForActiveTab();
  }
}

/** The menu's Delete row, which names the key that does the same. */
export function deleteAssetsEntry(assets: AnyAsset[], deps: DeleteAssetsDeps): ContextMenuEntry {
  return {
    type: 'item',
    label: assets.length > 1 ? t('am.menu.deleteItems', { count: assets.length }) : t('common.delete'),
    icon: 'trash',
    detail: formatHotkey('Delete'),
    destructive: true,
    onClick: () => deleteAssets(assets, deps),
  };
}
