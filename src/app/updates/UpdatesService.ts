import type { SettingsService } from '../services/SettingsService';
import { crossesFeatureRelease, isReleaseVersion } from '../changelog/version';
import type { CompanionRegistry } from './companions/CompanionRegistry';
import type { PartRecord } from './partRecords';
import { wentUp } from './parts/partStatus';
import { ATLAS_ID, type UpdatePart } from './parts/updateParts';
import type { StandingNotice } from './updateNotice';
import type { UpdatesStore } from './updatesStore';

/** A round of Obsidian's updates loads one part after another: the window waits this long after the last. */
export const QUIET_MS = 4000;

/** The updates window while it is open. */
export interface UpdatesWindowHandle {
  close(): void;
}

/** Opens the window on `initialId` (or its first part); `onClose` hears that it closed. Null where it could not open. */
export type OpenUpdatesWindow = (initialId: string | null, onClose: () => void) => UpdatesWindowHandle | null;

export interface UpdatesServiceOptions {
  readonly store: UpdatesStore;
  readonly companions: CompanionRegistry;
  readonly acknowledged: PartRecord;
  readonly settings: Pick<SettingsService, 'get'>;
  readonly installed: string;
  readonly existingInstallation: boolean;
  /** A release build whose bundled notes are of the installed version: only then does Atlas announce itself. */
  readonly announcesAtlas: boolean;
  readonly openWindow: OpenUpdatesWindow;
  /** The small notice after patch-only updates; `closed` hears its close button. */
  readonly announcePatch: (parts: readonly UpdatePart[], whatsNew: () => void, closed: () => void) => StandingNotice | null;
}

/**
 * Owns when the updates window opens: after an update of any part, once, when a round of updates has settled; never
 * during the welcome, outside the main window, or after Atlas unloaded. Closing the window, or the patch notice
 * in its place, records what was shown; Atlas unloading closes it without recording, since Atlas may be next in the round.
 */
export class UpdatesService {
  private window: UpdatesWindowHandle | undefined;
  /** The patch notice while it stands: one at a time, gone when the window opens or Atlas unloads. */
  private patchNotice: StandingNotice | null = null;
  private destroyed = false;
  /** Set once the welcome is done: nothing opens on its own before. */
  private started = false;
  private quiet: number | undefined;
  private pendingOpen: { mode: 'automatic' } | { mode: 'manual'; id: string | null } | undefined;
  private readonly stopCompanions: () => void;

  constructor(private readonly options: UpdatesServiceOptions) {
    // A fresh vault starts from what it has, as does a companion seen for the first time on this device.
    if (options.announcesAtlas && !options.existingInstallation && options.acknowledged.get(ATLAS_ID) === null) options.acknowledged.raise(ATLAS_ID, options.installed);
    this.stopCompanions = options.companions.subscribe(this.onCompanions);
    this.recordFirstSight();
  }

  /** The welcome is done (or there was none): from now on the window may open on its own. */
  start(): void {
    if (this.destroyed || this.started) return;
    this.started = true;
    this.waitForQuiet();
  }

  /** Opens the window on `id` (a waiting part, from the notice), or where it starts. */
  open(id: string | null = null): void {
    if (this.destroyed || this.window) return;
    if (!this.isMainWindowActive()) {
      this.waitForMainWindow({ mode: 'manual', id });
      window.focus();
      return;
    }
    this.cancelPendingOpen();
    this.hidePatchNotice();
    const handle = this.options.openWindow(id, () => {
      if (!this.window || this.window !== handle) return;
      this.window = undefined;
      this.record(this.options.store.getSnapshot().parts);
    });
    this.window = handle ?? undefined;
  }

  isOpen(): boolean {
    return this.window !== undefined;
  }

  destroy(): void {
    this.destroyed = true;
    this.stopCompanions();
    window.clearTimeout(this.quiet);
    this.cancelPendingOpen();
    this.hidePatchNotice();
    const open = this.window;
    this.window = undefined;
    open?.close();
  }

  private readonly onCompanions = (): void => {
    this.recordFirstSight();
    if (this.started) this.waitForQuiet();
  };

  private recordFirstSight(): void {
    const { companions, acknowledged } = this.options;
    const kept = acknowledged.all();
    let recorded = false;
    for (const companion of companions.list()) {
      if (kept.has(companion.id) || !isReleaseVersion(companion.installed)) continue;
      acknowledged.raise(companion.id, companion.installed);
      recorded = true;
    }
    if (recorded) this.options.store.refresh();
  }

  private waitForQuiet(): void {
    window.clearTimeout(this.quiet);
    this.quiet = window.setTimeout(() => this.showUpdates(), QUIET_MS);
  }

  /** What went up since this device last recorded it, by the rules of the settings. */
  private showUpdates(): void {
    if (this.destroyed || this.window) return;
    const updated = this.options.store.getSnapshot().parts.filter((part) => wentUp(part) && (part.id !== ATLAS_ID || this.options.announcesAtlas));
    if (updated.length === 0) return;
    const { settings } = this.options;
    // A patch that needs a newer Atlas is no small matter: the window says what to do.
    const patchOnly = updated.every((part) => part.status !== 'needsAtlas' && part.acknowledged !== null && !crossesFeatureRelease(part.acknowledged, part.installed));
    if (!settings.get('showChangelogOnUpdate') || (patchOnly && settings.get('changelogMajorUpdatesOnly'))) {
      this.record(updated);
      return;
    }
    this.hidePatchNotice();
    if (patchOnly) {
      // What's new leaves the recording to the window, which shows the parts as updated until it closes.
      this.patchNotice = this.options.announcePatch(updated, () => this.open(updated[0]!.id), () => this.record(updated));
      return;
    }
    if (!this.isMainWindowActive()) {
      this.waitForMainWindow({ mode: 'automatic' });
      return;
    }
    // What does not work yet comes before what is new.
    const first = updated.find((part) => part.status === 'needsAtlas') ?? updated.find((part) => part.status === 'updated') ?? updated[0]!;
    this.open(first.id);
  }

  /** Records each part at its installed version; Atlas only where its bundled notes are of that version. */
  private record(parts: readonly UpdatePart[]): void {
    if (this.destroyed) return;
    for (const part of parts) {
      if (part.id !== ATLAS_ID || this.options.announcesAtlas) this.options.acknowledged.raise(part.id, part.installed);
    }
    this.options.store.refresh();
  }

  private hidePatchNotice(): void {
    this.patchNotice?.hide();
    this.patchNotice = null;
  }

  private isMainWindowActive(): boolean {
    return typeof activeWindow === 'undefined' || activeWindow === window;
  }

  private waitForMainWindow(open: NonNullable<UpdatesService['pendingOpen']>): void {
    if (this.pendingOpen?.mode !== 'manual') this.pendingOpen = open;
    window.addEventListener('focus', this.onMainWindowFocus);
  }

  private readonly onMainWindowFocus = (): void => {
    // Let Obsidian update activeWindow before Modal.open reads it.
    queueMicrotask(() => {
      if (this.destroyed || !this.pendingOpen || !this.isMainWindowActive()) return;
      const pending = this.pendingOpen;
      this.cancelPendingOpen();
      if (pending.mode === 'manual') this.open(pending.id);
      else this.showUpdates();
    });
  };

  private cancelPendingOpen(): void {
    this.pendingOpen = undefined;
    window.removeEventListener('focus', this.onMainWindowFocus);
  }
}
