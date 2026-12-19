import type { App } from 'obsidian';
import { CLOSE_ASSET_MANAGERS_EVENT } from '../packages/components/asset-manager/hooks/useClosesOnRequest';
import { tabs, type Tab } from '../packages/components/asset-manager/types';
import { isRecord, isStringArray } from '../utils/guards';
import type { AssetManagerShow } from './apiTypes';

/** Opens the asset manager over the window on one of its tabs, or where it was left, showing what `show` names. */
export type OpenAssetManager = (tab?: Tab, show?: AssetManagerShow) => void;

/** What another plugin asked to be shown, taken as far as it reads; nothing for what is no such object. */
function showOf(value: unknown): AssetManagerShow | undefined {
  if (!isRecord(value)) return undefined;
  const { ids, search } = value;
  return { ...(isStringArray(ids) && { ids: [...ids] }), ...(typeof search === 'string' && { search }) };
}

const isTab = (id: unknown): id is Tab => (tabs as readonly unknown[]).includes(id);

/** `assetManager.open`: on the tab `tab` names; where it was left for none or one the manager has not. */
export function openAssetManagerOn(open: OpenAssetManager, tab: unknown, show?: unknown): void {
  open(isTab(tab) ? tab : undefined, showOf(show));
}

/** `assetManager.close`: every open asset manager closes, the one over the window and those in map views. */
export function closeAssetManagers(app: App): void {
  app.workspace.trigger(CLOSE_ASSET_MANAGERS_EVENT);
}
