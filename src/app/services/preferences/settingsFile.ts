import { overDefault } from '../atlasSettings';
import { t } from '../../i18n';
import { PREFERENCES } from './preferences';
import { sameValue, type AnyPreferenceRow, type PreferenceRow, type StoredChange, type StoredEntries } from './preferenceRow';

/** Keys that are no preferences and never go into the plugin's data: the input mode is the device's, the game system presets are vault files. */
const NOT_PREFERENCES = ['navigation', 'systemPresets'];

const ROWS: readonly AnyPreferenceRow[] = Object.values(PREFERENCES);

/** A data file that reads but holds no JSON: empty, or cut off by a crash or a sync conflict. */
export class BrokenSettingsFile extends Error {
  constructor(readonly keepCopy: () => Promise<string>) {
    super('The plugin data file holds no JSON');
    this.name = 'BrokenSettingsFile';
  }
}

export interface SettingsFileRead {
  /** The plugin's data; null for none, a first run's or a broken file's that was kept aside. */
  readonly data: unknown;
  /** The file is there and could not be read: a save would write the defaults over settings never read. */
  readonly unread: boolean;
  /** What the GM is told about the file, if anything. */
  readonly notice: string | null;
}

/**
 * Reads the plugin's data. A broken file is copied aside when `keepBroken` is set, and the settings
 * then start fresh; a file that cannot be read, or whose copy cannot be written, is left alone.
 */
export async function readSettingsFile(data: { loadData(): Promise<unknown> } | null, keepBroken: boolean): Promise<SettingsFileRead> {
  try {
    return { data: data ? await data.loadData() : null, unread: false, notice: null };
  } catch (error) {
    console.error('[SettingsService] Failed to read settings:', error);
    if (keepBroken && error instanceof BrokenSettingsFile) {
      try {
        return { data: null, unread: false, notice: t('notice.settingsBroken', { path: await error.keepCopy() }) };
      } catch (copyError) {
        console.error('[SettingsService] Failed to keep a copy of the settings file:', copyError);
      }
    }
    return { data: null, unread: true, notice: t('notice.settingsUnread') };
  }
}

/** The file's record as the settings keep it: without the keys that are no preferences, the values other devices write checked. */
export function asLoaded(loaded: Record<string, unknown>): Record<string, unknown> {
  const stored = Object.fromEntries(Object.entries(loaded).filter(([key]) => !NOT_PREFERENCES.includes(key)));
  for (const row of ROWS) {
    if (!row.onLoad) continue;
    for (const key of row.keys.filter((name) => name in stored)) {
      const checked = row.onLoad(stored[key]);
      if (checked === undefined) delete stored[key];
      else stored[key] = checked;
    }
  }
  return stored;
}

/**
 * What a change made here and not saved yet keeps when another device's file arrives: each key
 * whose value here differs from the one last saved, both merged over the key's default, so a key
 * the file lacks equals its default. A row that keeps another version's entries inside its value
 * (`rebasesOnArrival`) stores this device's value over what arrived, so the arrived entries stay.
 */
export function keptOnArrival(local: Record<string, unknown>, saved: Record<string, unknown>, arrived: StoredEntries): StoredChange {
  const changed = [...new Set([...Object.keys(local), ...Object.keys(saved)])].filter((key) => !sameValue(overDefault(key, local[key]), overDefault(key, saved[key])));
  const kept: Record<string, unknown> = Object.fromEntries(changed.map((key) => [key, local[key]]));
  for (const row of ROWS) {
    if (!row.rebasesOnArrival || !row.keys.some((key) => key in kept)) continue;
    const rebased = row as PreferenceRow<unknown, unknown>;
    Object.assign(kept, rebased.write(rebased.read((key) => local[key]), arrived));
  }
  return kept;
}
