import type { App } from 'obsidian';
import { CLOSE_ASSET_MANAGERS_EVENT } from '../packages/components/asset-manager/hooks/useClosesOnRequest';
import { tabs, type Tab } from '../packages/components/asset-manager/types';

/** Opens the asset manager over the window on one of its tabs, or where it was left. */
export type OpenAssetManager = (tab?: Tab) => void;

const isTab = (id: unknown): id is Tab => (tabs as readonly unknown[]).includes(id);

/** `assetManager.open`: on the tab `tab` names; where it was left for none or one the manager has not. */
export function openAssetManagerOn(open: OpenAssetManager, tab: unknown): void {
  open(isTab(tab) ? tab : undefined);
}

/** `assetManager.close`: every open asset manager closes, the one over the window and those in map views. */
export function closeAssetManagers(app: App): void {
  app.workspace.trigger(CLOSE_ASSET_MANAGERS_EVENT);
}
