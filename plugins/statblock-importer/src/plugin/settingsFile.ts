import { normalizePath, type App, type PluginManifest } from 'obsidian';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { setAsideUnreadable } from '../store/bookFiles';
import type { ImporterSettingsData } from './importerSettings';

/**
 * The importer's data file as Obsidian keeps it: `data.json` in the plugin's folder, read and written by the plugin's
 * `loadData` and `saveData`. Obsidian reads it as no file (`null`) where it is not there and as nothing (`undefined`)
 * where it does not parse, and writes over it all the same: one that stands and cannot be read is set aside first, where
 * the file's place is known. A save writes beside the settings what a later version wrote there and this one does not know.
 */

/** What of a plugin the settings are kept by; `app` and `manifest` say where its data file lies. */
export interface SettingsFile {
  loadData(): Promise<unknown>;
  saveData(data: unknown): Promise<void>;
  readonly app?: Pick<App, 'vault'>;
  readonly manifest?: Pick<PluginManifest, 'id' | 'dir'>;
}

const SETTINGS_KEYS: ReadonlySet<string> = new Set(['pageLayout', 'bookOnly', 'stripWidth', 'openLinksInAtlas', 'pageTurnAnimation', 'pageTurnSound', 'lastSystem', 'watch']);
const WATCH_KEYS: ReadonlySet<string> = new Set(['folders', 'passedOver']);
const FOLDER_KEYS: ReadonlySet<string> = new Set(['path', 'collectionId']);

function unknownOf(raw: unknown, known: ReadonlySet<string>): Record<string, unknown> {
  return isPlainRecord(raw) ? Object.fromEntries(Object.entries(raw).filter(([key]) => !known.has(key))) : {};
}

/** The settings as the data file keeps them: beside each part, what the file `read` last held there that this version does not know; a watched folder by its path. */
export function settingsFileData(data: ImporterSettingsData, read: Record<string, unknown> | null): Record<string, unknown> {
  const watch = read?.watch;
  const folders = isPlainRecord(watch) && Array.isArray(watch.folders) ? watch.folders.filter(isPlainRecord) : [];
  return {
    ...unknownOf(read, SETTINGS_KEYS),
    ...data,
    watch: {
      ...unknownOf(watch, WATCH_KEYS),
      ...data.watch,
      folders: data.watch.folders.map((folder) => ({ ...unknownOf(folders.find((each) => each.path === folder.path), FOLDER_KEYS), ...folder })),
    },
  };
}

/**
 * Sets the data file aside where it stands and holds no settings, as `data.unreadable.json`; says whether it did. Throws
 * where it cannot be read or its place is not known: it is not written over then either.
 */
export function setAsideData(file: SettingsFile): Promise<boolean> {
  const { app, manifest } = file;
  if (!app || !manifest) return Promise.reject(new Error('The data file\'s place is not known.'));
  const dir = manifest.dir ?? `${app.vault.configDir}/plugins/${manifest.id}`;
  return setAsideUnreadable(app.vault.adapter, normalizePath(`${dir}/data.json`), (text) => {
    try {
      const value: unknown = JSON.parse(text);
      return isPlainRecord(value) ? value : null;
    } catch {
      return null;
    }
  });
}
