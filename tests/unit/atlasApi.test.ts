import { afterEach, expect, it, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import { API_READY_EVENT, API_UNLOAD_EVENT, createAtlasApi, registerAtlasApi } from '../../src/app/api/atlasApi';
import type { AtlasApi } from '../../src/app/api/apiTypes';
import { API_VERSION } from '../../src/app/api/apiVersion';
import { appearanceSettings, tokenMenuItems, tokenOverlays } from '../../src/app/api/extensionPoints';
import { serializeTemplate } from '../../src/app/statblocks/format/templateFormat';
import { TemplateLibrary } from '../../src/app/statblocks/library/TemplateLibrary';
import { TEMPLATE_FORMAT } from '../../src/app/statblocks/model/templateTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const apps: App[] = [];
afterEach(() => {
  appearanceSettings.clear();
  tokenOverlays.clear();
  tokenMenuItems.clear();
  for (const app of apps.splice(0)) TemplateLibrary.release(app);
});

it('adds what another plugin hands in until it takes it back, and ignores what is not one', () => {
  const api = createAtlasApi({} as never, () => ({}) as never, '1.0.0');
  const remove = api.tokens.addOverlay({ image: 'data:image/png;base64,AA', span: 1.3 });
  expect(tokenOverlays.list()).toEqual([{ image: 'data:image/png;base64,AA', span: 1.3 }]);
  remove();
  remove();
  expect(tokenOverlays.list()).toEqual([]);

  for (const bad of [null, { image: '', span: 1 }, { image: 'x', span: 0 }, { image: 'x', span: Number.NaN }]) {
    api.tokens.addOverlay(bad as never)();
  }
  expect(tokenOverlays.list()).toEqual([]);

  const mount = (): void => undefined;
  const removeSetting = api.appearance.addSetting(mount);
  expect(appearanceSettings.list()).toEqual([mount]);
  removeSetting();
  expect(appearanceSettings.list()).toEqual([]);
  expect(Object.isFrozen(api) && Object.isFrozen(api.tokens) && Object.isFrozen(api.statblocks) && Object.isFrozen(api.collections) && Object.isFrozen(api.libraryTokens) && Object.isFrozen(api.assetManager) && Object.isFrozen(api.views)).toBe(true);
  expect(api.apiVersion).toEqual({ major: 0, minor: 3 });
  expect(api.apiVersion).toBe(API_VERSION);
});

it('lists the library\'s templates, built-ins first, then the vault\'s', async () => {
  const marsh = { format: TEMPLATE_FORMAT, version: 1, id: 'marsh-q3w8e1', fields: [], layout: { maxColumns: 1, blocks: [] } };
  const { app } = createInMemoryApp({ files: { 'atlas-vtt/statblock-templates/Marsh creature.atlastemplate': serializeTemplate(marsh) } });
  apps.push(app);
  const api = createAtlasApi(app, () => app, '1.0.0');
  const library = TemplateLibrary.forApp(app);
  await new Promise<void>((resolve) => {
    const stop = library.subscribe(() => { if (!library.isLoading()) { stop(); resolve(); } });
    if (!library.isLoading()) resolve();
  });

  const templates = api.statblocks.templates();
  expect(templates.at(-1)).toEqual({ id: 'marsh-q3w8e1', name: 'Marsh creature', builtIn: false });
  expect(templates.find((template) => template.id === 'builtin:cairn-creature')).toEqual({ id: 'builtin:cairn-creature', name: 'Cairn', builtIn: true });
  expect(templates.slice(0, -1).every((template) => template.builtIn)).toBe(true);
  expect(Object.isFrozen(templates) && Object.isFrozen(templates[0])).toBe(true);
});

it('does nothing once Atlas unloaded', async () => {
  const opened = vi.fn();
  const started = vi.fn(() => Promise.resolve(null));
  const api = createAtlasApi({} as never, () => null, '1.0.0', { openAssetManager: opened, openStartPage: started });
  api.assetManager.open('maps');
  api.assetManager.close();
  await expect(api.views.overlayHost()).resolves.toBeNull();
  expect(opened).not.toHaveBeenCalled();
  expect(started).not.toHaveBeenCalled();
  expect(api.statblocks.templates()).toEqual([]);
  expect(api.collections.list()).toEqual([]);
  expect(api.collections.defaultId()).toBeNull();
  await expect(api.collections.createWithDialog()).resolves.toBeNull();
  expect(api.gameSystems.list()).toEqual([]);
  api.tokens.addMenuItem({ title: 'Late', onClick: () => undefined });
  api.tokens.addOverlay({ image: 'data:image/png;base64,AA', span: 1 });
  api.appearance.addSetting(() => undefined);
  expect([tokenMenuItems.list(), tokenOverlays.list(), appearanceSettings.list()]).toEqual([[], [], []]);
  expect(api.tokens.list()).toEqual([]);
  expect(api.tokens.cellSize()).toBeNull();
  expect(() => { api.tokens.onChange(() => undefined)(); api.tokens.place([]); api.tokens.setColour(['t'], null); }).not.toThrow();
  await expect(api.libraryTokens.remove(['token-1'])).resolves.toBeUndefined();
  await expect(api.libraryTokens.create({ collectionId: 'c', name: 'n', image: new ArrayBuffer(8) })).rejects.toThrow('unloaded');
  await expect(api.libraryTokens.update('t', { name: 'n' })).rejects.toThrow('unloaded');
  await expect(api.libraryTokens.list('c')).rejects.toThrow('unloaded');
  const sheet = api.statblocks.sheet({} as HTMLElement, { templateId: 'x', values: {}, onChange: () => undefined });
  expect(() => { sheet.update({ templateId: 'x', values: {}, onChange: () => undefined }); sheet.destroy(); }).not.toThrow();
});

/** Atlas's plugin object as `registerAtlasApi` uses it: its layout comes when the test says, and it unloads when the test says. */
function atlasPlugin(): { plugin: Plugin & { api?: AtlasApi | undefined }; trigger: ReturnType<typeof vi.fn>; layoutReady: () => void; unload: () => void } {
  const { app } = createInMemoryApp();
  const ready: (() => void)[] = [];
  const unloads: (() => void)[] = [];
  vi.mocked(app.workspace.onLayoutReady).mockImplementation((callback: () => void) => { ready.push(callback); });
  const plugin = { app, manifest: { version: '1.0.0' }, register: (callback: () => void) => { unloads.push(callback); } } as unknown as Plugin & { api?: AtlasApi | undefined };
  return {
    plugin,
    trigger: vi.mocked(app.workspace.trigger),
    layoutReady: () => { for (const callback of ready.splice(0)) callback(); },
    unload: () => { for (const callback of unloads.splice(0)) callback(); },
  };
}

it('announces itself under the names plugins in users\' vaults listen for', () => {
  expect([API_READY_EVENT, API_UNLOAD_EVENT]).toEqual(['atlas-vtt:api-ready', 'atlas-vtt:api-unload']);
});

it('announces the API once the layout is ready, while Atlas runs', () => {
  const atlas = atlasPlugin();
  registerAtlasApi(atlas.plugin, { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) });
  const { api } = atlas.plugin;
  atlas.layoutReady();
  expect(atlas.trigger.mock.calls).toEqual([[API_READY_EVENT, api]]);
});

it('never announces an API Atlas took away before the layout was ready', () => {
  const atlas = atlasPlugin();
  registerAtlasApi(atlas.plugin, { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) });
  const { api } = atlas.plugin;
  atlas.unload();
  atlas.layoutReady();
  expect(atlas.trigger.mock.calls).toEqual([[API_UNLOAD_EVENT, api]]);
  expect(atlas.plugin.api).toBeUndefined();
});

it('keeps a token menu row until its plugin takes it back, and ignores what is not one', () => {
  const api = createAtlasApi({} as never, () => ({}) as never, '1.0.0');
  const onClick = (): void => undefined;
  const remove = api.tokens.addMenuItem({ title: 'Frame this token', icon: 'frame', onClick });
  expect(tokenMenuItems.list()).toEqual([{ title: 'Frame this token', icon: 'frame', onClick }]);
  expect(Object.isFrozen(tokenMenuItems.list()[0])).toBe(true);
  remove();
  expect(tokenMenuItems.list()).toEqual([]);

  // A row without an icon keeps the icon's room; one without words or without anything to do is none.
  api.tokens.addMenuItem({ title: 'Plain', onClick });
  expect(tokenMenuItems.list()).toEqual([{ title: 'Plain', onClick }]);
  for (const bad of [null, { title: ' ', onClick }, { title: 'No click' }, { title: 7, onClick }]) api.tokens.addMenuItem(bad as never)();
  expect(tokenMenuItems.list()).toHaveLength(1);
});
