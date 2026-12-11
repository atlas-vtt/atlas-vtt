import type { App, Plugin } from 'obsidian';
import type { AtlasApi, Remove, SettingMount, TokenMenuItem, TokenOverlay } from './apiTypes';
import { createTokenAccess, releaseMapWatches } from './tokenAccess';
import { API_VERSION } from './apiVersion';
import { appearanceSettings, tokenMenuItems, tokenOverlays } from './extensionPoints';

export const API_READY_EVENT = 'atlas-vtt:api-ready';
export const API_UNLOAD_EVENT = 'atlas-vtt:api-unload';

const nothing: Remove = () => undefined;

/** An overlay as another plugin hands it in, copied so it cannot change under Atlas; `null` when it is not one. */
function readOverlay(value: unknown): TokenOverlay | null {
  if (typeof value !== 'object' || value === null) return null;
  const image: unknown = Reflect.get(value, 'image');
  const span: unknown = Reflect.get(value, 'span');
  if (typeof image !== 'string' || image === '' || typeof span !== 'number' || !Number.isFinite(span) || span <= 0) return null;
  return Object.freeze({ image, span });
}

/** A menu row as another plugin hands it in, copied so it cannot change under Atlas; `null` when it is not one. */
function readMenuItem<T extends { title: string; icon?: string; onClick: (...args: never[]) => void }>(value: T): T | null {
  if (typeof value !== 'object' || value === null) return null;
  const title: unknown = Reflect.get(value, 'title');
  const icon: unknown = Reflect.get(value, 'icon');
  const onClick: unknown = Reflect.get(value, 'onClick');
  if (typeof title !== 'string' || title.trim() === '' || typeof onClick !== 'function') return null;
  return Object.freeze({ title, onClick, ...(typeof icon === 'string' && icon !== '' ? { icon } : {}) }) as T;
}

/** The API object: frozen; what other plugins add goes when Atlas unloads (`releaseExtensions`). */
export function createAtlasApi(app: App, atlasVersion: string): AtlasApi {
  const tokenAccess = createTokenAccess(app);
  return Object.freeze({
    apiVersion: API_VERSION,
    atlasVersion,
    appearance: Object.freeze({
      addSetting: (mount: SettingMount): Remove => (typeof mount === 'function' ? appearanceSettings.add(mount) : nothing),
    }),
    tokens: Object.freeze({
      addOverlay: (overlay: TokenOverlay): Remove => {
        const read = readOverlay(overlay);
        return read ? tokenOverlays.add(read) : nothing;
      },
      addMenuItem: (item: TokenMenuItem): Remove => {
        const read = readMenuItem(item);
        return read ? tokenMenuItems.add(read) : nothing;
      },
      list: tokenAccess.list,
      cellSize: tokenAccess.cellSize,
      onChange: tokenAccess.onChange,
      place: tokenAccess.place,
    }),
  });
}

/**
 * Exposes the API as `plugin.api` and announces it with `atlas-vtt:api-ready` (and its going with
 * `atlas-vtt:api-unload`), so a plugin that loaded first or later finds it either way.
 */
export function registerAtlasApi(plugin: Plugin & { api?: AtlasApi | undefined }): void {
  const { app } = plugin;
  const api = createAtlasApi(app, plugin.manifest.version);
  plugin.api = api;
  plugin.register(() => {
    releaseMapWatches();
    appearanceSettings.clear();
    tokenOverlays.clear();
    tokenMenuItems.clear();
    plugin.api = undefined;
    app.workspace.trigger(API_UNLOAD_EVENT, api);
  });
  app.workspace.onLayoutReady(() => app.workspace.trigger(API_READY_EVENT, api));
}
