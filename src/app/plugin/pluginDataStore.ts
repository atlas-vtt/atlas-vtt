import type { PluginDataStore } from '../services/SettingsService';

/** How long the second read waits: a sync tool holds a file it writes only for a moment. */
export const RETRY_DELAY_MS = 1000;

/**
 * The plugin's `data.json`, where a file that is there and cannot be read throws. Obsidian's
 * `loadData` logs such a file and returns `undefined`, `null` only for a missing one; a caller
 * that took either for "no settings yet" would save the defaults over the file. A failed read
 * is tried once more after a short wait.
 */
export function pluginDataStore(plugin: PluginDataStore, dataFileExists: () => Promise<boolean>): PluginDataStore {
  const read = async (): Promise<unknown> => {
    const loaded: unknown = await plugin.loadData();
    if (loaded !== undefined) return loaded;
    if (await dataFileExists()) throw new Error('The plugin data file is there but could not be read');
    return null;
  };
  return {
    loadData: async (): Promise<unknown> => {
      try {
        return await read();
      } catch {
        await new Promise((resolve) => window.setTimeout(resolve, RETRY_DELAY_MS));
        return read();
      }
    },
    saveData: (data: unknown): Promise<void> => plugin.saveData(data),
  };
}
