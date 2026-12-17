import type { App, Plugin } from 'obsidian';
import { TemplateLibrary } from '../statblocks/library/TemplateLibrary';
import { bookSummaries, removeBook, setBookProvider, upsertBook } from './apiBooks';
import { bookProvider } from '../books/bookProvider';
import { BookStore } from '../books/BookStore';
import { closeAssetManagers, openAssetManagerOn, type OpenAssetManager } from './apiAssetManager';
import { collectionSummaries, createCollectionWithDialog, defaultCollectionId } from './apiCollections';
import { gameSystemSummaries } from './apiGameSystems';
import { tokenRing } from './apiTokenRing';
import { createToken, listTokens, removeTokens, updateToken } from './apiTokens';
import type { AssetManagerTabId, AtlasApi, BookSummary, CollectionSummary, GameSystemSummary, Remove, SettingMount, TemplateSummary, TokenOverlay } from './apiTypes';
import { API_VERSION } from './apiVersion';
import { appearanceSettings, tokenOverlays } from './extensionPoints';
import { INERT_SHEET, releaseStatblockSheets, showStatblockSheet } from './statblockSheet';
import { createTokenAccess, releaseMapWatches } from './tokenAccess';
import { overlayHost, releaseOverlayHosts, type OpenStartPage } from './viewOverlay';

export const API_READY_EVENT = 'atlas-vtt:api-ready';
export const API_UNLOAD_EVENT = 'atlas-vtt:api-unload';

const nothing: Remove = () => undefined;

/** The app while Atlas runs; null once it unloaded, when every call does nothing. */
export type ApiApp = () => App | null;

/** What Atlas's plugin object does for the API: open the asset manager over the window, and a start page. */
export interface AtlasHosts {
  readonly openAssetManager: OpenAssetManager;
  readonly openStartPage: OpenStartPage;
}

const NO_HOSTS: AtlasHosts = { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) };

const unloaded = (): Promise<never> => Promise.reject(new Error('Atlas VTT has unloaded.'));

/** An overlay as another plugin hands it in, copied so it cannot change under Atlas; `null` when it is not one. */
function readOverlay(value: unknown): TokenOverlay | null {
  if (typeof value !== 'object' || value === null) return null;
  const image: unknown = Reflect.get(value, 'image');
  const span: unknown = Reflect.get(value, 'span');
  if (typeof image !== 'string' || image === '' || typeof span !== 'number' || !Number.isFinite(span) || span <= 0) return null;
  return Object.freeze({ image, span });
}

function templateSummaries(app: App): readonly TemplateSummary[] {
  return Object.freeze(TemplateLibrary.forApp(app).list().map((entry) => Object.freeze({ id: entry.template.id, name: entry.name, builtIn: entry.builtIn })));
}

/** `call` with the app while Atlas runs; what `gone` answers once it unloaded. */
function whileRunning<A extends unknown[], R>(app: ApiApp, gone: () => R, call: (running: App, ...args: A) => R): (...args: A) => R {
  return (...args) => {
    const running = app();
    return running ? call(running, ...args) : gone();
  };
}

/** The API object: frozen; what other plugins add goes when Atlas unloads (`registerAtlasApi`). */
export function createAtlasApi(app: App, running: ApiApp, atlasVersion: string, hosts: AtlasHosts = NO_HOSTS): AtlasApi {
  const tokenAccess = createTokenAccess(app);
  const stillRunning = (): boolean => running() !== null;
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
      list: tokenAccess.list,
      cellSize: tokenAccess.cellSize,
      onChange: tokenAccess.onChange,
      place: tokenAccess.place,
    }),
    statblocks: Object.freeze({
      templates: whileRunning(running, (): readonly TemplateSummary[] => [], templateSummaries),
      sheet: whileRunning(running, () => INERT_SHEET, showStatblockSheet),
    }),
    gameSystems: Object.freeze({
      list: whileRunning(running, (): readonly GameSystemSummary[] => [], gameSystemSummaries),
    }),
    collections: Object.freeze({
      list: whileRunning(running, (): readonly CollectionSummary[] => [], collectionSummaries),
      defaultId: whileRunning(running, () => null, defaultCollectionId),
      createWithDialog: whileRunning(running, () => Promise.resolve(null), (running) => createCollectionWithDialog(running, stillRunning)),
    }),
    libraryTokens: Object.freeze({
      list: whileRunning(running, unloaded, listTokens),
      create: whileRunning(running, unloaded, createToken),
      update: whileRunning(running, unloaded, updateToken),
      remove: whileRunning(running, () => Promise.resolve(), removeTokens),
      ring: tokenRing,
    }),
    books: Object.freeze({
      setProvider: whileRunning(running, (): Remove => nothing, setBookProvider),
      upsert: whileRunning(running, unloaded, upsertBook),
      remove: whileRunning(running, () => Promise.resolve(), removeBook),
      list: whileRunning(running, (): Promise<readonly BookSummary[]> => Promise.resolve([]), bookSummaries),
    }),
    assetManager: Object.freeze({
      open: whileRunning(running, () => undefined, (_app, tab?: AssetManagerTabId) => openAssetManagerOn(hosts.openAssetManager, tab)),
      close: whileRunning(running, () => undefined, closeAssetManagers),
    }),
    views: Object.freeze({
      overlayHost: whileRunning(running, () => Promise.resolve(null), (running) => overlayHost(running, hosts.openStartPage, stillRunning)),
    }),
  });
}

/**
 * Exposes the API as `plugin.api` and announces it with `atlas-vtt:api-ready` (and its going with
 * `atlas-vtt:api-unload`), so a plugin that loaded first or later finds it either way.
 */
export function registerAtlasApi(plugin: Plugin & { api?: AtlasApi | undefined }, hosts: AtlasHosts): void {
  const { app } = plugin;
  let running: App | null = app;
  const api = createAtlasApi(app, () => running, plugin.manifest.version, hosts);
  plugin.api = api;
  plugin.register(() => {
    running = null;
    releaseStatblockSheets();
    releaseOverlayHosts();
    releaseMapWatches();
    appearanceSettings.clear();
    tokenOverlays.clear();
    bookProvider.clear();
    BookStore.release(app);
    plugin.api = undefined;
    app.workspace.trigger(API_UNLOAD_EVENT, api);
  });
  app.workspace.onLayoutReady(() => {
    if (running) app.workspace.trigger(API_READY_EVENT, api);
  });
}
