import type { App } from 'obsidian';
import { CLOSE_ASSET_MANAGERS_EVENT } from '../packages/components/asset-manager/hooks/usePluginTabs';
import { tabs, type Tab } from '../packages/components/asset-manager/types';
import type { AssetManagerTab, AssetManagerTabWindow, Remove } from './apiTypes';
import { assetManagerTabs } from './extensionPoints';

const nothing: Remove = () => undefined;

/** A tab as another plugin hands it in, copied so it cannot change under Atlas; `null` when it is not one. */
function readTab(value: unknown): AssetManagerTab | null {
  if (typeof value !== 'object' || value === null) return null;
  const id: unknown = Reflect.get(value, 'id');
  const label: unknown = Reflect.get(value, 'label');
  const icon: unknown = Reflect.get(value, 'icon');
  const mount: unknown = Reflect.get(value, 'mount');
  if (typeof id !== 'string' || id === '' || typeof label !== 'string' || typeof icon !== 'string' || typeof mount !== 'function') return null;
  return Object.freeze({
    id, label, icon,
    mount: (host: HTMLElement, manager: AssetManagerTabWindow): (() => void) => {
      const teardown: unknown = Reflect.apply(mount, value, [host, manager]);
      return typeof teardown === 'function' ? () => { Reflect.apply(teardown, undefined, []); } : nothing;
    },
  });
}

/** Adds a tab to the asset manager; what is no tab, or a tab with an id already shown, adds nothing. */
export function addAssetManagerTab(tab: AssetManagerTab): Remove {
  const read = readTab(tab);
  if (!read || assetManagerTabs.list().some((each) => each.id === read.id)) return nothing;
  return assetManagerTabs.add(read);
}

/** Opens the asset manager on one of Atlas's tabs, or on `pluginTab` over the place it was left at. */
export type OpenAssetManager = (tab?: Tab, pluginTab?: string) => void;

const isAtlasTab = (id: string): id is Tab => (tabs as readonly string[]).includes(id);

/** `assetManager.open`: on the tab `tabId` names, Atlas's or a plugin's; where it was left for none or one no tab has. */
export function openAssetManagerOn(open: OpenAssetManager, tabId: unknown): void {
  if (typeof tabId !== 'string') open();
  else if (isAtlasTab(tabId)) open(tabId);
  else if (assetManagerTabs.list().some((tab) => tab.id === tabId)) open(undefined, tabId);
  else open();
}

/** `assetManager.close`: every open asset manager closes, the one over the window and those in map views. */
export function closeAssetManagers(app: App): void {
  app.workspace.trigger(CLOSE_ASSET_MANAGERS_EVENT);
}
