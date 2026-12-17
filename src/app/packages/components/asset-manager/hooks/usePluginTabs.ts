import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import type { AssetManagerTab } from '../../../../api/apiTypes';
import { assetManagerTabs } from '../../../../api/extensionPoints';
import { tabs, type Tab } from '../types';

const NONE: readonly AssetManagerTab[] = [];

/** Asks every open asset manager to close (`assetManager.close`): the global one and those of map views. */
export const CLOSE_ASSET_MANAGERS_EVENT = 'atlas-vtt:close-asset-managers';

/** Closes the open manager when another plugin asks, before it shows something the manager would lie over. */
export function useClosesOnRequest(app: App, isOpen: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!isOpen) return undefined;
    const ref = app.workspace.on(CLOSE_ASSET_MANAGERS_EVENT, onClose);
    return () => app.workspace.offref(ref);
  }, [app, isOpen, onClose]);
}

/** The tabs other plugins added to the asset manager, and the one shown over Atlas's tab. */
export interface PluginTabs {
  /** In the order they were added; none in a window opened to choose a map. */
  readonly list: readonly AssetManagerTab[];
  /** The tab chosen last, by its id, kept while its plugin is away so the window comes back to it; null for Atlas's tab. */
  readonly chosen: string | null;
  /** The chosen tab while its plugin offers it and the store does not lie over it; null shows Atlas's place. */
  readonly shown: AssetManagerTab | null;
  readonly choose: (id: string | null) => void;
}

/** `covered` while the store shows: a tab chosen before it shows again when the store is left. */
export function usePluginTabs(enabled: boolean, covered: boolean): PluginTabs {
  const added = useSyncExternalStore(assetManagerTabs.subscribe, assetManagerTabs.list);
  const list = enabled ? added : NONE;
  const [chosen, setChosen] = useState<string | null>(null);
  const choose = useCallback((id: string | null): void => setChosen(id), []);
  const shown = covered ? null : list.find((tab) => tab.id === chosen) ?? null;
  return { list, chosen, shown, choose };
}

/** A place of the tab strip: one of Atlas's tabs, or a tab another plugin added, by its id. */
export type StripPlace = { readonly tab: Tab } | { readonly plugin: string };

/** The tab strip's places in order (Atlas's tabs, then the plugins'), the one shown, and the way to another. */
export interface TabStrip {
  readonly places: readonly StripPlace[];
  readonly current: StripPlace;
  readonly goTo: (place: StripPlace) => void;
}

const keyOf = (place: StripPlace): string => ('tab' in place ? `tab:${place.tab}` : `plugin:${place.plugin}`);

/** The place `step` places away from the current one, around the strip's end. */
export function stepPlace({ places, current }: Pick<TabStrip, 'places' | 'current'>, step: number): StripPlace {
  const index = Math.max(places.findIndex((place) => keyOf(place) === keyOf(current)), 0);
  return places[(index + step + places.length) % places.length] ?? current;
}

/**
 * The strip over Atlas's tab and the plugins' tabs. `changeTab` leads back to Atlas's tabs (and itself lets go of a
 * plugin's tab); `showPlugin` shows a plugin's tab over the library.
 */
export function useTabStrip(activeTab: Tab, changeTab: (tab: Tab) => void, plugins: PluginTabs, showPlugin: (id: string) => void): TabStrip {
  const shownId = plugins.shown?.id ?? null;
  const places = useMemo((): StripPlace[] => [...tabs.map((tab) => ({ tab })), ...plugins.list.map((tab) => ({ plugin: tab.id }))], [plugins.list]);
  return useMemo((): TabStrip => ({
    places,
    current: shownId === null ? { tab: activeTab } : { plugin: shownId },
    goTo: (place) => ('tab' in place ? changeTab(place.tab) : showPlugin(place.plugin)),
  }), [places, activeTab, changeTab, shownId, showPlugin]);
}
