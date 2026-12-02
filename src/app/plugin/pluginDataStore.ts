import type { DataAdapter } from 'obsidian';
import type { PluginDataStore } from '../services/SettingsService';
import { BrokenSettingsFile } from '../services/preferences/settingsFile';

/** How long the second read waits: a sync tool holds a file it writes only for a moment. */
export const RETRY_DELAY_MS = 1000;

type FileAccess = Pick<DataAdapter, 'exists' | 'read' | 'rename'>;

const pad = (value: number): string => String(value).padStart(2, '0');
const stamp = (now: Date): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;

/**
 * Moves the broken file beside itself as `data.broken-<YYYY-MM-DD-HHmm>.json`, never over an earlier one; returns its
 * path. Moved, not copied: the next start is a plain first run, and a sync tool still writing the file finishes into
 * the moved one instead of having the fresh settings saved over it.
 */
async function keepAside(adapter: FileAccess, path: string): Promise<string> {
  const base = `${path.slice(0, path.lastIndexOf('/') + 1)}data.broken-${stamp(new Date())}`;
  let aside = `${base}.json`;
  for (let n = 2; await adapter.exists(aside); n++) aside = `${base}-${n}.json`;
  await adapter.rename(path, aside);
  return aside;
}

/**
 * The plugin's `data.json` at `path`, where a file that is there and cannot be used throws. Obsidian's
 * `loadData` logs such a file and returns `undefined`, `null` only for a missing one; a caller that
 * took either for "no settings yet" would save the defaults over the file. Its text is read again
 * to tell a file that cannot be read (held by a sync tool) from one that reads but holds no JSON
 * (`BrokenSettingsFile`). A failed read is tried once more after a short wait.
 */
export function pluginDataStore(plugin: PluginDataStore, adapter: FileAccess, path: string): PluginDataStore {
  const read = async (): Promise<unknown> => {
    const loaded: unknown = await plugin.loadData();
    if (loaded !== undefined) return loaded;
    if (!(await adapter.exists(path))) return null;
    const text = await adapter.read(path);
    try {
      const parsed: unknown = JSON.parse(text);
      return parsed;
    } catch {
      throw new BrokenSettingsFile(() => keepAside(adapter, path));
    }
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
