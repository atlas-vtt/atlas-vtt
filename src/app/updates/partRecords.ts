import { compareVersions, isReleaseVersion } from '../changelog/version';
import { isRecord } from '../utils/guards';
import { ATLAS_ID } from './parts/updateParts';

/** Device-local: the newest Atlas whose notes were shown and closed. Its key and format stay as Atlas has kept them. */
export const ATLAS_ACKNOWLEDGED_KEY = 'atlas-vtt:changelog';
/** Device-local: the newest Atlas the GM acted on in an update notice (Install, What's new, or closed it). */
export const ATLAS_ANNOUNCED_KEY = 'atlas-vtt:update-announced';
/** As the two above, for companions: a record of id to version. */
export const COMPANIONS_ACKNOWLEDGED_KEY = 'atlas-vtt:companions-acknowledged';
export const COMPANIONS_ANNOUNCED_KEY = 'atlas-vtt:companions-announced';

const MAX_COMPANIONS = 200;

/** Obsidian's local storage of the vault on this device (`app.loadLocalStorage`, `saveLocalStorage`). */
export interface DeviceStorage {
  load(key: string): unknown;
  save(key: string, value: unknown): void;
}

/**
 * One version per part, kept on this device: Atlas's under its own key as a plain version, every companion's in one
 * record. Only a release version is kept, and a kept version only rises, so a beta or a downgrade never moves it.
 */
export class PartRecord {
  constructor(private readonly storage: DeviceStorage, private readonly atlasKey: string, private readonly companionsKey: string) {}

  get(id: string): string | null {
    return this.all().get(id) ?? null;
  }

  all(): Map<string, string> {
    const kept = new Map<string, string>();
    const atlas = this.load(this.atlasKey);
    if (isReleaseVersion(atlas)) kept.set(ATLAS_ID, atlas);
    for (const [id, version] of Object.entries(this.companions())) kept.set(id, version);
    return kept;
  }

  raise(id: string, version: string): void {
    if (!isReleaseVersion(version)) return;
    const kept = this.get(id);
    if (kept !== null && compareVersions(kept, version) >= 0) return;
    if (id === ATLAS_ID) this.store(this.atlasKey, version);
    else this.store(this.companionsKey, { ...this.companions(), [id]: version });
  }

  private companions(): Record<string, string> {
    const stored = this.load(this.companionsKey);
    if (!isRecord(stored)) return {};
    const entries = Object.entries(stored).filter((entry): entry is [string, string] => entry[0] !== ATLAS_ID && isReleaseVersion(entry[1]));
    return Object.fromEntries(entries.slice(0, MAX_COMPANIONS));
  }

  private load(key: string): unknown {
    try {
      return this.storage.load(key);
    } catch (error) {
      console.error('[Atlas] Could not read what this device recorded of updates', error);
      return null;
    }
  }

  private store(key: string, value: unknown): void {
    try {
      this.storage.save(key, value);
    } catch (error) {
      console.error('[Atlas] Could not record an update on this device', error);
    }
  }
}
