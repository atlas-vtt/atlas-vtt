import type { App } from 'obsidian';
import { BookOpen, type LucideIcon } from 'lucide-react';
import { bookProvider } from '../books/bookProvider';
import { RENAMED_BOOK_PROVIDERS } from '../books/bookProviderIds';
import type { MessageKey } from '../i18n/types';
import { tabs, type Tab } from '../packages/components/asset-manager/types';

/**
 * A part of Atlas that another plugin provides. Its tab stays in the asset manager while the plugin is missing or
 * off, and says how to get it there, so a GM who never installed it still finds what it does.
 */
export interface OptionalModule {
  /** Stored in `hiddenTabs` (`data.json`) once the GM hides it: never renamed. */
  tab: Tab;
  /** The plugin's id in Obsidian's community directory. */
  pluginId: string;
  name: MessageKey;
  description: MessageKey;
  icon: LucideIcon;
  /** What the plugin registers while it serves Atlas, followed: anything but null. */
  served: { subscribe: (listener: () => void) => () => void; get: () => unknown };
}

export const OPTIONAL_MODULES: readonly OptionalModule[] = [{
  tab: 'books',
  pluginId: 'atlas-books',
  name: 'am.module.books.name',
  description: 'am.module.books.description',
  icon: BookOpen,
  served: bookProvider,
}];

export const moduleOfTab = (tab: Tab): OptionalModule | undefined => OPTIONAL_MODULES.find((module) => module.tab === tab);

/** Plugin ids that may provide `module`: its current id first, then any former id renamed to it. */
function candidatePluginIds(module: OptionalModule): string[] {
  const ids = [module.pluginId];
  for (const [former, current] of RENAMED_BOOK_PROVIDERS) {
    if (current === module.pluginId) ids.push(former);
  }
  return ids;
}

/** The installed plugin id for `module` (preferring an enabled id, then current over renamed legacy ids), or `null`. */
export function installedModulePluginId(app: App, module: OptionalModule): string | null {
  const plugins = app.plugins;
  const manifests = plugins?.manifests;
  if (!manifests) return null;
  const installed = candidatePluginIds(module).filter((id) => Boolean(manifests[id]));
  return installed.find((id) => plugins.enabledPlugins.has(id)) ?? installed[0] ?? null;
}

/** Where the module's plugin is: not installed, installed but off, on but not serving Atlas yet, or serving it. */
export function moduleState(app: App, module: OptionalModule): 'missing' | 'off' | 'starting' | 'ready' {
  const plugins = app.plugins;
  if (module.served.get() !== null) return 'ready';
  const installedId = installedModulePluginId(app, module);
  if (!installedId) return 'missing';
  return plugins?.enabledPlugins.has(installedId) ? 'starting' : 'off';
}

/** The asset manager's tabs in order, without those of the modules the GM hid. */
export function shownTabs(hidden: readonly string[]): readonly Tab[] {
  return hidden.length === 0 ? tabs : tabs.filter((tab) => !(moduleOfTab(tab) && hidden.includes(tab)));
}
