import type { DataAdapter } from 'obsidian';
import type { PluginDataStore } from '../services/SettingsService';
import { BrokenSettingsFile } from '../services/preferences/settingsFile';

/** How long the second read waits: a sync tool holds a file it writes only for a moment. */
export const RETRY_DELAY_MS = 1000;

type FileAccess = Pick<DataAdapter, 'exists' | 'read' | 'copy'>;

const pad = (value: number): string => String(value).padStart(2, '0');
const stamp = (now: Date): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;

/** Copies the broken file, byte for byte, beside it as `data.broken-<YYYY-MM-DD-HHmm>.json`, never over an earlier copy; returns its path. */
async function keepCopy(adapter: FileAccess, path: string): Promise<string> {
  const base = `${path.slice(0, path.lastIndexOf('/') + 1)}data.broken-${stamp(new Date())}`;
  let copy = `${base}.json`;
  for (let n = 2; await adapter.exists(copy); n++) copy = `${base}-${n}.json`;
  await adapter.copy(path, copy);
  return copy;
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
      throw new BrokenSettingsFile(() => keepCopy(adapter, path));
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
