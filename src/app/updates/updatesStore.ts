import type { ReleaseBundle } from '../changelog/types';
import type { SettingsService } from '../services/SettingsService';
import { CURRENT_API } from '../api/apiVersion';
import type { CompanionRegistry } from './companions/CompanionRegistry';
import type { PartRecord } from './partRecords';
import { ATLAS_ID, ATLAS_REPOSITORY, updateParts, type UpdatePart } from './parts/updateParts';
import type { UpdateWatch, WatchedPart } from './UpdateWatch';

/** What the updates window and the settings draw, as it is now. */
export interface UpdatesSnapshot {
  readonly parts: readonly UpdatePart[];
  readonly checking: boolean;
  /** When the last look ended (`Date.now()`); null before the first. */
  readonly checkedAt: number | null;
  readonly showAfterUpdates: boolean;
}

export interface UpdatesSources {
  readonly installed: string;
  readonly bundle: ReleaseBundle;
  readonly companions: CompanionRegistry;
  readonly watch: UpdateWatch;
  readonly acknowledged: PartRecord;
  readonly settings: Pick<SettingsService, 'get' | 'onChange'>;
}

/** The parts the update check looks up: Atlas and every companion that signed in. */
export function watchedParts(installed: string, companions: CompanionRegistry): WatchedPart[] {
  return [{ id: ATLAS_ID, repository: ATLAS_REPOSITORY, installed }, ...companions.list()];
}

/** Turns the companions, the looks, this device's records and the settings into one snapshot, made anew on a change. */
export class UpdatesStore {
  private snapshot: UpdatesSnapshot | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[];

  constructor(private readonly sources: UpdatesSources) {
    this.stops = [sources.companions.subscribe(this.refresh), sources.watch.onChange(this.refresh), sources.settings.onChange(this.refresh)];
  }

  getSnapshot = (): UpdatesSnapshot => {
    this.snapshot ??= this.read();
    return this.snapshot;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** Something the snapshot reads changed, such as what this device recorded. */
  refresh = (): void => {
    this.snapshot = null;
    for (const listener of [...this.listeners]) listener();
  };

  dispose(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.listeners.clear();
  }

  private read(): UpdatesSnapshot {
    const { installed, bundle, companions, watch, acknowledged, settings } = this.sources;
    return {
      parts: updateParts({
        atlas: { installed, notes: bundle.releases },
        companions: companions.list(),
        published: watch.published(),
        acknowledged: acknowledged.all(),
        offeredApi: CURRENT_API,
      }),
      checking: watch.isChecking(),
      checkedAt: watch.lastChecked(),
      showAfterUpdates: settings.get('showChangelogOnUpdate'),
    };
  }
}
