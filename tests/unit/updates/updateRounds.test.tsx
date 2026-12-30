// @vitest-environment jsdom
import React, { act } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as obsidian from 'obsidian';
import { App, type Plugin } from 'obsidian';
import { createAtlasApi, registerAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, CompanionSignIn } from '../../../src/app/api/apiTypes';
import { companions } from '../../../src/app/updates/companions/CompanionRegistry';
import { FetchedNotes } from '../../../src/app/updates/notes/fetchedNotes';
import {
  ATLAS_ACKNOWLEDGED_KEY,
  COMPANIONS_ACKNOWLEDGED_KEY,
  COMPANIONS_ANNOUNCED_KEY,
  PartRecord,
} from '../../../src/app/updates/partRecords';
import { registerUpdates } from '../../../src/app/updates/registerUpdates';
import { QUIET_MS } from '../../../src/app/updates/UpdatesService';
import { UpdatesStore, watchedParts } from '../../../src/app/updates/updatesStore';
import { UpdateWatch } from '../../../src/app/updates/UpdateWatch';
import { UpdatesModal } from '../../../src/app/updates/window/UpdatesModal';
import { UpdatesWindow, type UpdatesActions } from '../../../src/app/updates/window/UpdatesWindow';
import { CURRENT_API } from '../../../src/app/api/apiVersion';

/** One this Atlas does not offer yet. */
const NEWER_API = { major: CURRENT_API.major, minor: CURRENT_API.minor + 1 };

interface WorkspaceStub {
  onLayoutReady: (cb: () => void) => void;
  trigger: (name: string, ...args: unknown[]) => void;
  on: (name: string, cb: (...args: unknown[]) => void) => { name: string; cb: (...args: unknown[]) => void };
  offref: (ref: { name: string; cb: (...args: unknown[]) => void }) => void;
  fireLayoutReady: () => void;
}

function makeWorkspace(layoutReadyNow = true): WorkspaceStub {
  const readyCbs: Array<() => void> = [];
  const events = new Map<string, Set<(...args: unknown[]) => void>>();
  let ready = layoutReadyNow;
  return {
    onLayoutReady(cb: () => void) {
      if (ready) cb();
      else readyCbs.push(cb);
    },
    fireLayoutReady() {
      ready = true;
      for (const cb of readyCbs.splice(0)) cb();
    },
    trigger(name: string, ...args: unknown[]) {
      for (const cb of [...(events.get(name) ?? [])]) cb(...args);
    },
    on(name: string, cb: (...args: unknown[]) => void) {
      const set = events.get(name) ?? new Set();
      set.add(cb);
      events.set(name, set);
      return { name, cb };
    },
    offref(ref: { name: string; cb: (...args: unknown[]) => void }) {
      events.get(ref.name)?.delete(ref.cb);
    },
  };
}

/** A notice on its way out is gone from the page only once its animation ends, which jsdom never runs. */
const STANDING = '.notice:not(.atlas-notice--leaving)';
const activeUnloads: Array<() => void> = [];
const openedModals: UpdatesModal[] = [];

function makeAtlasEnv(options: {
  atlasVersion?: string;
  bundle?: { version: string; releases: Array<{ version: string; date?: string; title?: string; markdown: string }> };
  storage?: Record<string, unknown>;
  manifests?: Record<string, { id: string; name: string; author: string; version: string }>;
  flags?: Partial<Record<'showChangelogOnUpdate' | 'changelogMajorUpdatesOnly' | 'checkForUpdates', boolean>>;
  layoutReadyNow?: boolean;
  existingInstallation?: boolean;
} = {}) {
  const atlasVersion = options.atlasVersion ?? '0.25.0';
  const app = new App();
  for (const [k, v] of Object.entries(options.storage ?? {})) app.localStorage.set(k, v);
  const manifests = { ...(options.manifests ?? {}) };
  const plugins: Record<string, unknown> = {};
  Reflect.set(app, 'plugins', { manifests, plugins });
  const workspace = makeWorkspace(options.layoutReadyNow ?? true);
  app.workspace = workspace;

  const cleanups: Array<() => void> = [];
  const plugin = {
    app,
    manifest: { id: 'atlas-vtt', version: atlasVersion },
    register: (cb: () => void) => { cleanups.push(cb); },
    registerInterval: (id: number) => {
      cleanups.push(() => window.clearInterval(id));
      return id;
    },
  } as unknown as Plugin & { api?: AtlasApi | undefined };
  plugins['atlas-vtt'] = plugin;

  const settingsListeners = new Set<() => void>();
  const flags = {
    showChangelogOnUpdate: true,
    changelogMajorUpdatesOnly: false,
    checkForUpdates: true,
    ...options.flags,
  };
  const settings = {
    get: (name: keyof typeof flags) => flags[name],
    set: (name: keyof typeof flags, value: boolean) => {
      flags[name] = value;
      for (const listener of [...settingsListeners]) listener();
    },
    onChange: (listener: () => void) => {
      settingsListeners.add(listener);
      return () => { settingsListeners.delete(listener); };
    },
  };

  registerAtlasApi(plugin, { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) });
  const bundle = options.bundle ?? {
    version: atlasVersion,
    releases: [
      { version: atlasVersion, title: 'Current', markdown: '- Current release notes.' },
      { version: '0.24.0', title: 'Previous', markdown: '- Previous release notes.' },
    ],
  };
  const updates = registerUpdates(plugin, settings as never, {
    existingInstallation: options.existingInstallation ?? true,
    releaseBuild: true,
    bundle,
  });

  const signIn = (id: string, version: string, extra: Partial<CompanionSignIn> = {}, meta?: { name?: string; author?: string }) => {
    manifests[id] = {
      id,
      name: meta?.name ?? (id === 'atlas-books' ? 'Atlas VTT - Books' : id),
      author: meta?.author ?? 'Author',
      version,
    };
    return plugin.api!.companions.signIn({
      id,
      repository: `someone/${id}`,
      needsApi: { major: 0, minor: 4 },
      notes: [{ version, markdown: `- ${id} ${version} notes.` }],
      ...extra,
    });
  };

  const unload = () => {
    for (const cb of cleanups.splice(0)) cb();
  };
  activeUnloads.push(unload);

  return { app, workspace, plugin, updates, manifests, flags, settings, signIn, unload };
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  openedModals.splice(0);
  vi.spyOn(UpdatesModal.prototype, 'open').mockImplementation(function (this: UpdatesModal) {
    openedModals.push(this);
    this.onOpen();
  });
  vi.spyOn(UpdatesModal.prototype, 'close').mockImplementation(function (this: UpdatesModal) {
    this.onClose();
  });
});

afterEach(async () => {
  await act(async () => {
    for (const unload of activeUnloads.splice(0)) unload();
  });
  cleanup();
  document.body.replaceChildren();
  companions.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('updates as Obsidian loads, reloads and unloads the parts', () => {
  it('draws notes with a quoted list', async () => {
    vi.useFakeTimers();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = makeAtlasEnv({
      atlasVersion: '0.25.0',
      storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'weather-fx': '1.0.0' } },
    });
    env.signIn('weather-fx', '1.1.0', {
      notes: [{ version: '1.1.0', markdown: '### Important\n\n> - Remember to back up your vault.' }],
    });
    env.updates.service.start();
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });
    expect(openedModals).toHaveLength(1);
    const modal = openedModals[0]!;
    const weatherBtn = [...modal.contentEl.querySelectorAll('button')].find((b) => b.textContent?.includes('weather-fx'))!;
    expect(weatherBtn).toBeTruthy();
    await act(async () => { weatherBtn.click(); });
    expect(modal.contentEl.textContent).toContain('Remember to back up your vault.');
    consoleError.mockRestore();
  });

  it('opens the window for a companion that went up to a version that needs a newer Atlas', async () => {
    vi.useFakeTimers();
    const env = makeAtlasEnv({
      atlasVersion: '0.25.0',
      storage: {
        [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0',
        [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.4' },
      },
    });
    env.updates.service.start();
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });
    expect(openedModals).toHaveLength(0);

    // Obsidian updates Books from 0.1.4 -> 0.2.0, which requires API 0.5 (newer than Atlas's 0.4).
    env.signIn('atlas-books', '0.2.0', { needsApi: NEWER_API });
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });

    expect(openedModals).toHaveLength(1);
  });

  it('opens on the companion that needs a newer Atlas where others went up too', async () => {
    vi.useFakeTimers();
    const env = makeAtlasEnv({ storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.4' } } });
    env.signIn('atlas-books', '0.1.5', { needsApi: NEWER_API });
    env.updates.service.start();
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });
    expect(openedModals[0]!.contentEl.querySelector('.atlas-updates__title h3')!.textContent).toBe('Books');
  });

  it('names in its notice only what still waits once one of two updates is installed', async () => {
    vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url }: { url: string }) => ({
      status: 200, text: JSON.stringify(url.includes('atlas-books') ? { id: 'atlas-books', version: '0.1.4' } : { id: 'atlas-vtt', version: '0.26.0' }),
    })) as never);
    const env = makeAtlasEnv({ storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.3' } } });
    const texts = (): (string | null)[] => [...document.querySelectorAll(`${STANDING} .atlas-update-notice__text`)].map((el) => el.textContent);
    const signOut = env.signIn('atlas-books', '0.1.3');
    await env.updates.watch.check();
    expect(texts()).toEqual(['Updates for Atlas VTT and Books are ready to install.']);
    signOut();
    env.signIn('atlas-books', '0.1.4');
    expect(texts()).toEqual(['Atlas VTT 0.26.0 is ready to install.']);
    env.unload();
    expect(texts()).toEqual([]);
  });

  it('announces an update even where a newer release is already known', async () => {
    vi.useFakeTimers();
    vi.spyOn(obsidian, 'requestUrl').mockImplementation(async ({ url }) => {
      if (url.includes('atlas-books')) return { status: 200, text: JSON.stringify({ id: 'atlas-books', version: '0.1.4' }) } as never;
      return { status: 200, text: JSON.stringify({ id: 'atlas-vtt', version: '0.25.0' }) } as never;
    });
    const env = makeAtlasEnv({
      atlasVersion: '0.25.0',
      storage: {
        [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0',
        [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.2' },
        [COMPANIONS_ANNOUNCED_KEY]: { 'atlas-books': '0.1.4' },
      },
    });
    const signOut = env.signIn('atlas-books', '0.1.2');
    await env.updates.watch.check();
    env.updates.service.start();
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });
    expect(openedModals).toHaveLength(0);

    // Books updates 0.1.2 -> 0.1.3 while UpdateWatch already knows 0.1.4 is published.
    signOut();
    env.signIn('atlas-books', '0.1.3');
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });

    expect(openedModals.length + document.querySelectorAll('.notice').length).toBeGreaterThan(0);
  });

  it('shows every skipped patch in the window the patch notice opens, and records nothing before it closes', async () => {
    vi.useFakeTimers();
    const env = makeAtlasEnv({
      atlasVersion: '0.25.2',
      bundle: {
        version: '0.25.2',
        releases: [
          { version: '0.25.2', title: 'Patch 2', markdown: '- Second patch fix.' },
          { version: '0.25.1', title: 'Patch 1', markdown: '- First patch fix.' },
          { version: '0.25.0', title: 'Feature', markdown: '- Base feature.' },
        ],
      },
      storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' },
    });
    env.updates.service.start();
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });
    expect(document.querySelector('.atlas-update-notice__text')?.textContent).toBe('Atlas VTT 0.25.2 is installed.');
    const whatsNewBtn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'What’s new')!;
    await act(async () => { whatsNewBtn.click(); });

    expect(openedModals).toHaveLength(1);
    const modal = openedModals[0]!;
    expect({
      versionHeader: modal.contentEl.querySelector('.atlas-updates__title p')?.textContent,
      showsSkippedPatchNote: modal.contentEl.textContent?.includes('First patch fix.'),
      acknowledgedBeforeClose: env.app.localStorage.get(ATLAS_ACKNOWLEDGED_KEY),
    }).toEqual({
      versionHeader: '0.25.0 → 0.25.2',
      showsSkippedPatchNote: true,
      acknowledgedBeforeClose: '0.25.0',
    });
  });

  it('keeps one patch notice when another companion signs in later', async () => {
    vi.useFakeTimers();
    const env = makeAtlasEnv({
      atlasVersion: '0.25.0',
      storage: {
        [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0',
        [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.3', 'weather-fx': '1.0.0' },
      },
    });
    env.updates.service.start();
    env.signIn('atlas-books', '0.1.4');
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });
    expect(document.querySelectorAll('.notice')).toHaveLength(1);

    // 5s later (while notice #1 is still on screen), Weather finishes loading with no update.
    env.signIn('weather-fx', '1.0.0');
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });

    const texts = [...document.querySelectorAll(`${STANDING} .atlas-update-notice__text`)].map((el) => el.textContent);
    expect(texts).toEqual(['Books 0.1.4 is installed.']);
  });

  it('takes the patch notice away when Atlas unloads, and records nothing', async () => {
    vi.useFakeTimers();
    const env = makeAtlasEnv({
      atlasVersion: '0.24.0',
      storage: {
        [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0',
        [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.3' },
      },
    });
    env.updates.service.start();
    env.signIn('atlas-books', '0.1.4');
    await act(async () => { vi.advanceTimersByTime(QUIET_MS); });
    expect(document.querySelectorAll('.notice')).toHaveLength(1);

    // Obsidian unloads Atlas 0.24.0 to install Atlas 0.25.0.
    await act(async () => { env.unload(); });
    const noticesAfterUnload = document.querySelectorAll(STANDING).length;

    const orphanWhatsNew = [...document.querySelectorAll('button')].find((b) => b.textContent === 'What’s new');
    orphanWhatsNew?.click();

    expect({
      noticesAfterUnload,
      openedAfterUnload: openedModals.length,
      recordedAfterDeadClick: env.app.localStorage.get(COMPANIONS_ACKNOWLEDGED_KEY),
    }).toEqual({
      noticesAfterUnload: 0,
      openedAfterUnload: 0,
      recordedAfterDeadClick: { 'atlas-books': '0.1.3' },
    });
  });

  it('says nothing when Atlas unloads during a look', async () => {
    let resolveBooks!: (value: { status: number; text: string }) => void;
    vi.spyOn(obsidian, 'requestUrl').mockImplementation(({ url }) => {
      if (url.includes('atlas-books')) {
        return new Promise((resolve) => { resolveBooks = resolve as never; }) as never;
      }
      return Promise.resolve({ status: 200, text: JSON.stringify({ id: 'atlas-vtt', version: '0.26.0' }) }) as never;
    });

    const env = makeAtlasEnv({
      atlasVersion: '0.25.0',
      storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' },
      flags: { checkForUpdates: true },
    });
    env.signIn('atlas-books', '0.1.4');

    const checkPromise = env.updates.watch.check();
    await act(async () => { env.unload(); });
    resolveBooks({ status: 200, text: JSON.stringify({ id: 'atlas-books', version: '0.2.0' }) });
    await checkPromise;

    const noticeTexts = [...document.querySelectorAll('.atlas-update-notice__text')].map((el) => el.textContent);
    const whatsNew = [...document.querySelectorAll('button')].find((b) => b.textContent === 'What’s new');
    whatsNew?.click();

    expect({
      noticeTexts,
      openedAfterDeadClick: openedModals.length,
      announcedAfterDeadClick: env.app.localStorage.get(COMPANIONS_ANNOUNCED_KEY),
    }).toEqual({
      noticeTexts: [],
      openedAfterDeadClick: 0,
      announcedAfterDeadClick: undefined,
    });
  });

  it('never looks when Atlas unloaded before the layout was ready', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({
      status: 200,
      text: JSON.stringify({ id: 'atlas-vtt', version: '0.26.0' }),
    } as never);

    const env = makeAtlasEnv({
      atlasVersion: '0.25.0',
      storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' },
      flags: { checkForUpdates: true },
      layoutReadyNow: false,
    });
    await act(async () => { env.unload(); });
    env.workspace.fireLayoutReady();
    await act(async () => { vi.advanceTimersByTime(15_000); });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('looks 15 seconds after the layout is ready and then every hour, until Atlas unloads', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(obsidian, 'requestUrl').mockResolvedValue({ status: 200, text: JSON.stringify({ id: 'atlas-vtt', version: '0.25.0' }) } as never);
    const env = makeAtlasEnv({ storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' }, layoutReadyNow: false });
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(fetchSpy).not.toHaveBeenCalled();
    env.workspace.fireLayoutReady();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(fetchSpy).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(3_600_000); });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    await act(async () => { env.unload(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3_600_000); });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('offers no release a companion went up to during the look', async () => {
    let resolveBooks!: (value: { status: number; text: string }) => void;
    vi.spyOn(obsidian, 'requestUrl').mockImplementation(({ url }) => {
      if (url.includes('atlas-books')) {
        return new Promise((resolve) => { resolveBooks = resolve as never; }) as never;
      }
      return Promise.resolve({ status: 200, text: JSON.stringify({ id: 'atlas-vtt', version: '0.25.0' }) }) as never;
    });

    const env = makeAtlasEnv({
      atlasVersion: '0.25.0',
      storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.3' } },
      flags: { checkForUpdates: true },
    });
    const signOut = env.signIn('atlas-books', '0.1.3');
    const checkPromise = env.updates.watch.check();

    // While the fetch is in flight, Obsidian updates Books from 0.1.3 -> 0.1.4.
    signOut();
    env.signIn('atlas-books', '0.1.4');

    resolveBooks({ status: 200, text: JSON.stringify({ id: 'atlas-books', version: '0.1.4' }) });
    await checkPromise;

    const noticeTexts = [...document.querySelectorAll('.atlas-update-notice__text')].map((el) => el.textContent);
    expect(noticeTexts).toEqual([]);
  });

  it('can open the window again after it failed to open once', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let calls = 0;
    vi.spyOn(UpdatesModal.prototype, 'open').mockImplementation(function (this: UpdatesModal) {
      calls += 1;
      if (calls === 1) throw new Error('transient modal error');
      openedModals.push(this);
      this.onOpen();
    });

    const env = makeAtlasEnv({ atlasVersion: '0.25.0', storage: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' } });
    env.updates.service.open();
    expect(openedModals).toHaveLength(0);

    env.updates.service.open();
    expect(openedModals).toHaveLength(1);
    consoleError.mockRestore();
  });

  it('stays on the part being read when Check again finds an update, and reads no notes unasked', async () => {
    const manifests: Record<string, unknown> = {
      'atlas-books': { id: 'atlas-books', name: 'Atlas VTT - Books', author: 'Fabian Urbanek', version: '0.1.4' },
    };
    const app = { plugins: { manifests } } as unknown as App;
    const api = createAtlasApi(app, () => app, '0.25.0');
    api.companions.signIn({
      id: 'atlas-books',
      repository: 'atlas-vtt/atlas-books',
      needsApi: { major: 0, minor: 3 },
      notes: [{ version: '0.1.4', markdown: '- Books notes.' }],
    });
    const storage = new Map<string, unknown>([
      [ATLAS_ACKNOWLEDGED_KEY, '0.25.0'],
      [COMPANIONS_ACKNOWLEDGED_KEY, { 'atlas-books': '0.1.4' }],
    ]);
    const acknowledged = new PartRecord(
      { load: (k) => storage.get(k), save: (k, v) => { storage.set(k, v); } },
      ATLAS_ACKNOWLEDGED_KEY,
      COMPANIONS_ACKNOWLEDGED_KEY,
    );
    const published: Record<string, string> = {};
    const watch = new UpdateWatch({
      parts: () => watchedParts('0.25.0', companions),
      readPublished: async (part) => published[part.id] ?? null,
      enabled: () => true,
      online: () => true,
      announced: { get: () => '99.0.0', raise: () => undefined },
      announce: () => undefined,
    });
    const store = new UpdatesStore({
      installed: '0.25.0',
      bundle: { version: '0.25.0', releases: [{ version: '0.25.0', markdown: '- Atlas notes.' }] },
      companions,
      watch,
      acknowledged,
      settings: { get: () => true, onChange: () => () => undefined } as never,
    });
    const fetchChangelog = vi.fn(async () => ({ status: 200, text: '## 0.2.0\n- New Books.' }));
    const actions: UpdatesActions = {
      checkAgain: () => void watch.check({ force: true }),
      install: () => undefined,
      updateAtlas: () => undefined,
      setShowAfterUpdates: () => undefined,
      close: () => undefined,
    };

    render(<UpdatesWindow store={store} fetched={new FetchedNotes(fetchChangelog)} actions={actions} initialId={null} />);
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Atlas VTT');

    published['atlas-books'] = '0.2.0';
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check again' })); });

    expect({
      heading: screen.getByRole('heading', { level: 3 }).textContent,
      fetchedUrls: fetchChangelog.mock.calls.map(([url]) => url),
    }).toEqual({
      heading: 'Atlas VTT',
      fetchedUrls: [],
    });
  });
});
