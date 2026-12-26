import { requireApiVersion, type Plugin } from 'obsidian';
import releaseBundle from '../changelog/recentReleases.json';
import type { ReleaseBundle } from '../changelog/types';
import type { SettingsService } from '../services/SettingsService';
import { companions } from './companions/CompanionRegistry';
import { ATLAS_ACKNOWLEDGED_KEY, ATLAS_ANNOUNCED_KEY, COMPANIONS_ACKNOWLEDGED_KEY, COMPANIONS_ANNOUNCED_KEY, PartRecord, type DeviceStorage } from './partRecords';
import type { UpdatePart } from './parts/updateParts';
import { openCommunityPlugins, openPluginPage, openUpdate } from './pluginPages';
import { obsidianFetch, readPublishedVersion } from './publishedVersion';
import { announcePatch, announceUpdates, type NoticePart, type StandingNotice } from './updateNotice';
import { UpdatesService } from './UpdatesService';
import { UpdatesStore, watchedParts } from './updatesStore';
import { UpdateWatch } from './UpdateWatch';
import { UpdatesModal } from './window/UpdatesModal';

/** After the layout, so a check never slows the start. */
const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 60 * 60 * 1000;

export interface Updates {
  readonly service: UpdatesService;
  readonly watch: UpdateWatch;
  readonly store: UpdatesStore;
}

interface UpdatesOptions {
  readonly existingInstallation: boolean;
  readonly releaseBuild: boolean;
  readonly bundle?: ReleaseBundle;
}

/**
 * The updates window over Atlas and the companions that signed in, the look for newer releases once after start and
 * then every hour while the GM's switch is on, and the notices of both. Everything goes when Atlas unloads.
 */
export function registerUpdates(plugin: Plugin, settings: SettingsService, options: UpdatesOptions): Updates {
  const { app } = plugin;
  const installed = plugin.manifest.version;
  const bundle = options.bundle ?? releaseBundle;
  const storage: DeviceStorage = {
    load: (key) => {
      const value: unknown = app.loadLocalStorage(key);
      return value;
    },
    save: (key, value) => { app.saveLocalStorage(key, value); },
  };
  const acknowledged = new PartRecord(storage, ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY);
  /** One waiting part opens its page in Obsidian; several open Obsidian's Community plugins page, where all wait. */
  const install = (id: string, several: boolean): void => {
    if (several) openCommunityPlugins(app, id);
    else openPluginPage(id);
  };
  let service: UpdatesService | undefined;
  let updateNotice: StandingNotice | null = null;
  const watch = new UpdateWatch({
    parts: () => watchedParts(installed, companions),
    readPublished: (part) => readPublishedVersion(obsidianFetch, part.repository, part.id, requireApiVersion),
    enabled: () => settings.get('checkForUpdates'),
    online: () => navigator.onLine,
    announced: new PartRecord(storage, ATLAS_ANNOUNCED_KEY, COMPANIONS_ANNOUNCED_KEY),
    announce: (found, acted) => {
      const [first] = found;
      if (!first) return;
      updateNotice?.hide();
      updateNotice = announceUpdates(found.map((each) => noticePart(each.id, each.version)), {
        install: () => install(first.id, found.length > 1),
        whatsNew: () => service?.open(first.id),
      }, acted);
    },
  });
  const store = new UpdatesStore({ installed, bundle, companions, acknowledged, settings, watch });
  // Obsidian installed what the notice still offers: Atlas itself reloads then, a companion only signs in anew.
  store.subscribe(() => {
    if (updateNotice && watch.available().length === 0) updateNotice.hide();
  });
  const noticePart = (id: string, version: string): NoticePart => {
    const part = store.getSnapshot().parts.find((each) => each.id === id);
    return { name: part?.name ?? id, version, icon: part?.icon ?? null };
  };
  service = new UpdatesService({
    store, companions, acknowledged, settings, installed,
    existingInstallation: options.existingInstallation,
    announcesAtlas: options.releaseBuild && bundle.version === installed,
    openWindow: (initialId, onClose) => {
      const modal = new UpdatesModal(app, {
        store, initialId, onClose, fetch: obsidianFetch,
        actions: {
          checkAgain: () => void watch.check({ force: true }),
          install: (part: UpdatePart, waiting: number) => install(part.id, waiting > 1),
          updateAtlas: openUpdate,
          setShowAfterUpdates: (shown) => settings.set('showChangelogOnUpdate', shown),
        },
      });
      try {
        modal.open();
      } catch (error) {
        console.error('[Atlas] Could not open the updates window', error);
        return null;
      }
      return { close: () => modal.close() };
    },
    announcePatch: (parts, whatsNew, closed) => announcePatch(parts.map((part) => ({ name: part.name, version: part.installed, icon: part.icon })), whatsNew, closed),
  });
  const running = service;
  let unloaded = false;
  plugin.register(() => {
    unloaded = true;
    running.destroy();
    watch.dispose();
    updateNotice?.hide();
    store.dispose();
  });
  app.workspace.onLayoutReady(() => {
    if (unloaded) return;
    const first = window.setTimeout(() => void watch.check(), FIRST_CHECK_MS);
    plugin.register(() => window.clearTimeout(first));
    plugin.registerInterval(window.setInterval(() => void watch.check(), CHECK_EVERY_MS));
  });
  return { service: running, watch, store };
}
