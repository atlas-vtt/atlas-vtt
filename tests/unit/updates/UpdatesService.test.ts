// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { CompanionSignIn } from '../../../src/app/api/apiTypes';
import { companions } from '../../../src/app/updates/companions/CompanionRegistry';
import { ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY, PartRecord } from '../../../src/app/updates/partRecords';
import { QUIET_MS, UpdatesService } from '../../../src/app/updates/UpdatesService';
import { UpdatesStore, watchedParts } from '../../../src/app/updates/updatesStore';
import { UpdateWatch } from '../../../src/app/updates/UpdateWatch';
import type { UpdatePart } from '../../../src/app/updates/parts/updateParts';

const BUNDLE = { version: '0.25.0', releases: ['0.25.0', '0.24.0', '0.23.0'].map((version) => ({ version, title: 'Changes', markdown: '- Fixed.' })) };

/** Obsidian as Atlas meets it: the installed plugins' manifests, local storage, and the settings that silence. */
function harness(options: { atlas?: string; acknowledged?: Record<string, unknown>; existing?: boolean; announcesAtlas?: boolean; showAfterUpdates?: boolean; featureOnly?: boolean } = {}) {
  const installed = options.atlas ?? '0.25.0';
  const manifests: Record<string, { id: string; name: string; author: string; version: string }> = {};
  const storage = new Map<string, unknown>(Object.entries(options.acknowledged ?? { [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0' }));
  const app = { plugins: { manifests } } as unknown as App;
  const api = createAtlasApi(app, () => app, installed);
  const flags = { showChangelogOnUpdate: options.showAfterUpdates ?? true, changelogMajorUpdatesOnly: options.featureOnly ?? false, checkForUpdates: true };
  const settings = { get: (name: keyof typeof flags) => flags[name], onChange: () => () => undefined };
  const acknowledged = new PartRecord({ load: (key) => storage.get(key), save: (key, value) => { storage.set(key, value); } }, ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY);
  const watch = new UpdateWatch({ parts: () => watchedParts(installed, companions), readPublished: async () => null, enabled: () => true, online: () => true, announced: { get: () => null, raise: () => undefined }, announce: () => undefined });
  const store = new UpdatesStore({ installed, bundle: BUNDLE, companions, watch, acknowledged, settings: settings as never });
  const windows: Array<{ initialId: string | null; close: () => void; parts: () => readonly UpdatePart[] }> = [];
  const patches: Array<{ parts: readonly UpdatePart[]; whatsNew: () => void; closed: () => void; standing: boolean }> = [];
  const service = new UpdatesService({
    store, companions, acknowledged, settings: settings as never, installed,
    existingInstallation: options.existing ?? true,
    announcesAtlas: options.announcesAtlas ?? true,
    // Obsidian's Modal: closing it calls its onClose.
    openWindow: (initialId, onClose) => {
      const handle = { initialId, close: onClose, parts: () => store.getSnapshot().parts };
      windows.push(handle);
      return { close: onClose };
    },
    announcePatch: (parts, whatsNew, closed) => {
      const notice = { parts, whatsNew, closed, standing: true };
      patches.push(notice);
      return { hide: () => { notice.standing = false; } };
    },
  });
  /** Installs a companion in Obsidian, as its manifest says, and lets it sign in as it loads. */
  const load = (id: string, version: string, signIn: Partial<CompanionSignIn> = {}) => {
    manifests[id] = { id, name: id === 'atlas-books' ? 'Atlas VTT - Books' : 'Example Weather', author: 'Someone', version };
    return api.companions.signIn({ id, repository: `someone/${id}`, needsApi: { major: 0, minor: 4 }, notes: [{ version, markdown: '- New.' }], ...signIn });
  };
  return { service, store, storage, windows, patches, load, flags };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  companions.clear();
});

const companionsRecord = (storage: Map<string, unknown>) => storage.get(COMPANIONS_ACKNOWLEDGED_KEY);

describe('the updates window after an update', () => {
  it('opens once, when the round has settled, and records what it showed on closing', () => {
    const { service, storage, windows } = harness();
    service.start();
    vi.advanceTimersByTime(QUIET_MS - 1);
    expect(windows).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(windows).toHaveLength(1);
    expect(windows[0]!.parts().map((part) => [part.name, part.status])).toEqual([['Atlas VTT', 'updated']]);
    windows[0]!.close();
    expect(storage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe('0.25.0');
    service.start();
    vi.advanceTimersByTime(QUIET_MS * 2);
    expect(windows).toHaveLength(1);
  });

  it('waits for every sign-in of a round, before and after Atlas, and gives one window', () => {
    const { service, windows, load, storage } = harness({ acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.2' } } });
    // Books loaded before Atlas was ready, Example Weather three seconds after.
    load('atlas-books', '0.1.3');
    service.start();
    vi.advanceTimersByTime(3000);
    load('weather-fx', '1.4.0');
    vi.advanceTimersByTime(QUIET_MS - 1);
    expect(windows).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(windows).toHaveLength(1);
    expect(windows[0]!.parts().map((part) => [part.id, part.status])).toEqual([['atlas-vtt', 'updated'], ['atlas-books', 'updated'], ['weather-fx', 'current']]);
    windows[0]!.close();
    expect(companionsRecord(storage)).toEqual({ 'atlas-books': '0.1.3', 'weather-fx': '1.4.0' });
  });

  it('shows a part that signs in while it is open, and records it on closing', () => {
    const { service, windows, load, storage } = harness({ acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.2' } } });
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    load('atlas-books', '0.1.3');
    expect(windows[0]!.parts().map((part) => part.id)).toEqual(['atlas-vtt', 'atlas-books']);
    vi.advanceTimersByTime(QUIET_MS);
    expect(windows).toHaveLength(1);
    windows[0]!.close();
    expect(companionsRecord(storage)).toEqual({ 'atlas-books': '0.1.3' });
  });

  it('opens for a companion that loaded again because Obsidian updated it', () => {
    const { service, windows, load } = harness({ acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' } });
    const signOut = load('atlas-books', '0.1.3');
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect(windows).toHaveLength(0);
    signOut();
    load('atlas-books', '0.2.0');
    vi.advanceTimersByTime(QUIET_MS);
    expect(windows).toHaveLength(1);
    expect(windows[0]!.parts().find((part) => part.id === 'atlas-books')).toMatchObject({ status: 'updated', acknowledged: '0.1.3', installed: '0.2.0' });
  });

  it('records a companion seen for the first time without a word', () => {
    const { service, windows, patches, load, storage } = harness({ acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' } });
    load('atlas-books', '0.1.4');
    load('beta-thing', '2.0.0-beta.1');
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect([windows.length, patches.length]).toEqual([0, 0]);
    expect(companionsRecord(storage)).toEqual({ 'atlas-books': '0.1.4' });
  });

  it('closes without recording when Atlas unloads, in the middle of a round or with the window open', () => {
    const early = harness();
    early.service.start();
    vi.advanceTimersByTime(QUIET_MS - 1);
    early.service.destroy();
    vi.advanceTimersByTime(QUIET_MS);
    expect(early.windows).toHaveLength(0);

    const open = harness();
    open.service.start();
    vi.advanceTimersByTime(QUIET_MS);
    open.service.destroy();
    expect(open.storage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe('0.24.0');
    open.service.open();
    open.load('atlas-books', '0.1.4');
    vi.advanceTimersByTime(QUIET_MS);
    expect(open.windows).toHaveLength(1);
  });

  it('never opens on its own before the welcome is done', () => {
    const { windows, load } = harness();
    load('atlas-books', '0.1.4');
    vi.advanceTimersByTime(QUIET_MS * 3);
    expect(windows).toHaveLength(0);
  });
});

describe('patches and the settings that silence', () => {
  it('gives a small notice in place of the window where every part went up by a patch only', () => {
    const { service, windows, patches, storage } = harness({ atlas: '0.25.1', acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' } });
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect(windows).toHaveLength(0);
    expect(patches[0]!.parts.map((part) => `${part.name} ${part.installed}`)).toEqual(['Atlas VTT 0.25.1']);
    patches[0]!.closed();
    expect(storage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe('0.25.1');
  });

  it("shows the part as updated in the window What's new opens, and records it when that closes", () => {
    const { service, windows, patches, load, storage } = harness({ acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.2' } } });
    load('atlas-books', '0.1.4');
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    patches[0]!.whatsNew();
    expect(windows[0]!.initialId).toBe('atlas-books');
    expect(windows[0]!.parts().find((part) => part.id === 'atlas-books')).toMatchObject({ status: 'updated', acknowledged: '0.1.2' });
    expect(patches[0]!.standing).toBe(false);
    windows[0]!.close();
    expect(companionsRecord(storage)).toEqual({ 'atlas-books': '0.1.4' });
  });

  it('keeps one patch notice: a later sign-in replaces it, and Atlas unloading takes it away', () => {
    const { service, patches, load } = harness({ acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.2', 'weather-fx': '1.0.0' } } });
    load('atlas-books', '0.1.4');
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    load('weather-fx', '1.0.1');
    vi.advanceTimersByTime(QUIET_MS);
    expect(patches.map((notice) => [notice.parts.length, notice.standing])).toEqual([[1, false], [2, true]]);
    service.destroy();
    expect(patches[1]!.standing).toBe(false);
  });

  it('opens the window where one part of the round brought features', () => {
    const { service, windows, patches, load } = harness({ atlas: '0.25.1', acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.4' } } });
    load('atlas-books', '0.2.0');
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect([windows.length, patches.length]).toEqual([1, 0]);
  });

  it.each([
    ['feature updates only, after a patch', { atlas: '0.25.1', acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' }, featureOnly: true }, '0.25.1'],
    ['show after updates off', { showAfterUpdates: false }, '0.25.0'],
    ['a fresh vault', { existing: false, acknowledged: {} }, '0.25.0'],
  ])('records silently with %s', (_name, options, recorded) => {
    const { service, windows, patches, storage } = harness(options);
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect([windows.length, patches.length]).toEqual([0, 0]);
    expect(storage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe(recorded);
  });

  it('records nothing of Atlas in a fresh vault whose build does not announce it', () => {
    const { service, storage } = harness({ existing: false, acknowledged: {}, announcesAtlas: false });
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect(storage.has(ATLAS_ACKNOWLEDGED_KEY)).toBe(false);
  });

  it('opens for an existing vault that never recorded a version, showing only the installed release as new', () => {
    const { service, windows } = harness({ acknowledged: {} });
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect(windows[0]!.parts()[0]).toMatchObject({ status: 'updated', acknowledged: null });
  });

  it('neither announces nor records a beta build', () => {
    const { service, windows, storage } = harness({ atlas: '0.26.0-beta.1' });
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect(windows).toHaveLength(0);
    service.open();
    windows[0]!.close();
    expect(storage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe('0.24.0');
  });

  it('leaves Atlas out of a build whose notes are of another version, while it opens by hand', () => {
    const { service, windows, storage } = harness({ announcesAtlas: false });
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    expect(windows).toHaveLength(0);
    service.open();
    windows[0]!.close();
    expect(storage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe('0.24.0');
  });
});

describe('the main window', () => {
  it('waits until the main window has the focus, by hand too', async () => {
    vi.stubGlobal('activeWindow', {});
    vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    const { service, windows } = harness();
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    service.open('atlas-books');
    expect(windows).toHaveLength(0);
    vi.stubGlobal('activeWindow', window);
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    expect(windows.map((each) => each.initialId)).toEqual(['atlas-books']);
  });

  it('opens nothing on a focus after Atlas unloaded', async () => {
    vi.stubGlobal('activeWindow', {});
    const { service, windows } = harness();
    service.start();
    vi.advanceTimersByTime(QUIET_MS);
    service.destroy();
    vi.stubGlobal('activeWindow', window);
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    expect(windows).toHaveLength(0);
  });
});
