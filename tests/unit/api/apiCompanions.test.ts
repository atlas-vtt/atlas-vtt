import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import { createAtlasApi, registerAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, CompanionSignIn } from '../../../src/app/api/apiTypes';
import { readCompanionSignIn } from '../../../src/app/api/apiCompanions';
import { companions } from '../../../src/app/updates/companions/CompanionRegistry';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

afterEach(() => companions.clear());

const MANIFESTS = {
  'atlas-books': { id: 'atlas-books', name: 'Atlas VTT - Books', author: 'Fabian Urbanek', version: '0.1.4' },
  'weather-fx': { id: 'weather-fx', name: 'Example Weather', author: 'Rain Maker', version: '1.3.0' },
  'atlas-vtt': { id: 'atlas-vtt', name: 'Atlas VTT', author: 'Fabian Urbanek', version: '0.25.0' },
};

/** An app whose Obsidian has these plugins installed, as `app.plugins.manifests` lists them. */
function appWith(manifests: Record<string, unknown> = MANIFESTS): App {
  return { plugins: { manifests } } as unknown as App;
}

const books: CompanionSignIn = {
  id: 'atlas-books',
  repository: 'someone/elsewhere',
  needsApi: { major: 0, minor: 4 },
  icon: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E',
  notes: [{ version: '0.1.3', markdown: '- Older.' }, { version: '0.1.4', date: '2026-12-23', markdown: '- Dark pages.' }],
};

describe('companions.signIn', () => {
  it('takes name and version from Obsidian, and an official repository from Atlas', () => {
    const api = createAtlasApi(appWith(), () => appWith(), '0.25.0');
    api.companions.signIn(books);
    expect(companions.list()).toEqual([{
      id: 'atlas-books', name: 'Books', maker: { official: true }, repository: 'atlas-vtt/atlas-books', installed: '0.1.4',
      needsApi: { major: 0, minor: 4 }, icon: books.icon,
      notes: [{ version: '0.1.4', date: '2026-12-23', markdown: '- Dark pages.' }, { version: '0.1.3', markdown: '- Older.' }],
    }]);
    expect(api.currentApi).toEqual({ major: 0, minor: 5 });
    expect(api.apiVersion).toEqual({ major: 0, minor: 3 });
  });

  it('names the author of a community companion and keeps its repository', () => {
    const app = appWith();
    createAtlasApi(app, () => app, '0.25.0').companions.signIn({ id: 'weather-fx', repository: 'rain/weather-fx', needsApi: { major: 0, minor: 4 }, notes: [] });
    expect(companions.list()[0]).toMatchObject({ name: 'Example Weather', maker: { official: false, author: 'Rain Maker' }, repository: 'rain/weather-fx', icon: null });
  });

  it('never takes a companion for an official one because its manifest names no author', () => {
    const app = appWith({ 'weather-fx': { ...MANIFESTS['weather-fx'], author: '' } });
    createAtlasApi(app, () => app, '0.25.0').companions.signIn({ id: 'weather-fx', repository: 'atlas-vtt/atlas-books', needsApi: { major: 0, minor: 4 }, notes: [] });
    expect(companions.list()[0]?.maker).toEqual({ official: false, author: null });
  });

  it('replaces a second sign-in of the same id, and the first one\'s Remove then does nothing', () => {
    const manifests: Record<string, typeof MANIFESTS['atlas-books']> = { 'atlas-books': { ...MANIFESTS['atlas-books'] } };
    const app = appWith(manifests);
    const api = createAtlasApi(app, () => app, '0.25.0');
    const first = api.companions.signIn(books);
    // Obsidian updated it and it loaded again: the new manifest, a new sign-in.
    manifests['atlas-books'] = { ...MANIFESTS['atlas-books'], version: '0.1.5' };
    const second = api.companions.signIn(books);
    first();
    expect(companions.list().map((each) => each.installed)).toEqual(['0.1.5']);
    second();
    second();
    expect(companions.list()).toEqual([]);
  });

  it('turns away what is no sign-in, or names a plugin Obsidian has not installed', () => {
    const app = appWith();
    const api = createAtlasApi(app, () => app, '0.25.0');
    const hostile = new Proxy({}, { get: () => { throw new Error('boom'); } });
    const bad: unknown[] = [
      null, 'atlas-books', hostile,
      { ...books, id: 'not-installed' },
      { ...books, id: 'atlas-vtt' },
      { ...books, id: '__proto__' },
      { ...books, id: 'Atlas Books' },
      { ...books, repository: 'atlas-vtt/../../evil' },
      { ...books, repository: 'https://example.com/a/b' },
      { ...books, repository: 'a/..' },
      { ...books, needsApi: { major: -1, minor: 0 } },
      { ...books, needsApi: { major: 0.5, minor: 0 } },
      { ...books, needsApi: undefined },
    ];
    for (const value of bad) expect(() => api.companions.signIn(value as CompanionSignIn)()).not.toThrow();
    expect(companions.list()).toEqual([]);
  });

  it('copies and freezes what it takes, caps it, and leaves out what it cannot show', () => {
    const notes = [
      { version: '0.1.4-beta.1', markdown: 'beta' },
      { version: 'v0.1.4', markdown: 'prefixed' },
      { version: '0.1.4', markdown: 'x'.repeat(50_000), date: 'yesterday', title: 7 },
      { version: '0.1.4', markdown: 'duplicate' },
      ...Array.from({ length: 300 }, (_, i) => ({ version: `0.0.${i}`, markdown: '-' })),
    ];
    const handed = { ...books, icon: 'javascript:alert(1)', notes };
    const read = readCompanionSignIn(handed)!;
    handed.notes.splice(0);
    expect(Object.isFrozen(read) && Object.isFrozen(read.notes) && Object.isFrozen(read.notes[0])).toBe(true);
    expect(read.icon).toBeUndefined();
    expect(read.notes[0]).toEqual({ version: '0.1.4', markdown: 'x'.repeat(20_000) });
    expect(read.notes.length).toBe(40);
    expect(readCompanionSignIn({ ...books, icon: `data:image/png;base64,${'A'.repeat(300_000)}` })!.icon).toBeUndefined();
    expect(readCompanionSignIn({ ...books, notes: 'none' })!.notes).toEqual([]);
  });

  it('works without Obsidian\'s registry of manifests, by signing nobody in', () => {
    for (const app of [{} as App, { plugins: {} } as unknown as App, { plugins: { manifests: { 'atlas-books': 'odd' } } } as unknown as App]) {
      createAtlasApi(app, () => app, '0.25.0').companions.signIn(books);
    }
    expect(companions.list()).toEqual([]);
  });
});

/** Atlas's plugin object as `registerAtlasApi` uses it, with Books installed. */
function atlasPlugin(): { plugin: Plugin & { api?: AtlasApi | undefined }; unload: () => void } {
  const { app } = createInMemoryApp();
  Reflect.set(app, 'plugins', { manifests: MANIFESTS });
  const unloads: (() => void)[] = [];
  vi.mocked(app.workspace.onLayoutReady).mockImplementation(() => undefined);
  const plugin = { app, manifest: { version: '0.25.0' }, register: (callback: () => void) => { unloads.push(callback); } } as unknown as Plugin & { api?: AtlasApi | undefined };
  return { plugin, unload: () => { for (const callback of unloads.splice(0)) callback(); } };
}

it('forgets every companion when Atlas unloads, and signs none in through an API kept from before', () => {
  const atlas = atlasPlugin();
  registerAtlasApi(atlas.plugin, { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) });
  const api = atlas.plugin.api!;
  const remove = api.companions.signIn(books);
  expect(companions.list()).toHaveLength(1);
  atlas.unload();
  expect(companions.list()).toEqual([]);
  api.companions.signIn(books);
  remove();
  expect(companions.list()).toEqual([]);
});
