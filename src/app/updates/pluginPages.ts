import type { App } from 'obsidian';
import { isRecord } from '../utils/guards';
import { ATLAS_ID } from './parts/updateParts';

/** Obsidian's page of a plugin, which reads the published manifest afresh and offers Update at once. */
export function openPluginPage(id: string): void {
  window.open(`obsidian://show-plugin?id=${encodeURIComponent(id)}`);
}

/** Hands Atlas's update to Obsidian: Atlas never installs anything itself. */
export function openUpdate(): void {
  openPluginPage(ATLAS_ID);
}

/**
 * Obsidian's Community plugins page in its settings, where every waiting update is one press away. `app.setting` is
 * undocumented, so it is used through guards, and the page of `fallbackId` opens where it cannot be.
 */
export function openCommunityPlugins(app: App, fallbackId: string): void {
  try {
    const setting: unknown = Reflect.get(app, 'setting');
    if (isRecord(setting) && typeof setting.open === 'function' && typeof setting.openTabById === 'function') {
      Reflect.apply(setting.open, setting, []);
      Reflect.apply(setting.openTabById, setting, ['community-plugins']);
      return;
    }
  } catch (error) {
    console.error('[Atlas] Could not open the Community plugins settings', error);
  }
  openPluginPage(fallbackId);
}
