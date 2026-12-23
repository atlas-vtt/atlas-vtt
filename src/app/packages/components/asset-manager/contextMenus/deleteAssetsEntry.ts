import type * as React from 'react';
import type { App } from 'obsidian';
import type { ContextMenuEntry } from '../../../../react/components/context-menu/AtlasContextMenu';
import type { AnyAsset } from '../types';
import type { AssetService } from '../../../../services/AssetService';
import { carryOutAssetDelete, planAssetDelete, type AssetDeletePlan } from '../../../../services/assetDelete';
import { confirmAction } from '../../../../ui/confirmDialog';
import { showAtlasToast } from '../../../../react/components/AtlasToast';
import { deleteConfirmation } from '../utils/deleteConfirmation';
import { planLeavingFocus } from '../utils/leavingFocus';
import { showMove } from '../utils/optimisticMove';
import { formatHotkey } from '../../../../keyboard/mapHotkeys';
import { areBooks, deleteBookCards } from '../utils/bookActions';
import { t } from '../../../../i18n';

export interface DeleteAssetsDeps {
  app: App;
  assetService: AssetService | null;
  setAssets: React.Dispatch<React.SetStateAction<AnyAsset[]>>;
  setSelectedAssetIds: React.Dispatch<React.SetStateAction<string[]>>;
  loadAssetsForActiveTab: () => Promise<void>;
}

/** Carries `plan` out; false, with a toast saying why, when the delete failed. */
async function carryOut(app: App, assetService: AssetService, plan: AssetDeletePlan): Promise<boolean> {
  try {
    await carryOutAssetDelete(app, assetService, plan);
    return true;
  } catch (error) {
    console.error('[deleteAssets] Error deleting assets:', error);
    const reason = error instanceof Error ? error.message : String(error);
    const [first] = plan.asked;
    showAtlasToast(plan.asked.length === 1 && first
      ? t('am.deleteFailed', { name: first.name, error: reason })
      : t('am.deleteManyFailed', { count: plan.asked.length, error: reason }));
    return false;
  }
}

/** Deletes `assets` once the GM confirmed it, with what goes with them; the menu's Delete and the Delete key. Books are deleted as the Books tab deletes them. */
export async function deleteAssets(assets: AnyAsset[], deps: DeleteAssetsDeps): Promise<void> {
  if (areBooks(assets)) return deleteBookCards(deps.app, assets, deps.setSelectedAssetIds);
  const { app, assetService } = deps;
  if (!assetService) return;
  const ids = assets.map((asset) => asset.id);
  const plan = await planAssetDelete(app, assetService, ids);
  // Cards the index no longer holds: the grid catches up, and there is nothing to confirm.
  if (plan.asked.length === 0) {
    await deps.loadAssetsForActiveTab();
    return;
  }
  const focus = planLeavingFocus(ids);
  const confirmed = await confirmAction(deleteConfirmation(plan));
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
    ok = await carryOut(app, assetService, plan);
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
