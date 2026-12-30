import type { App, Plugin } from 'obsidian';
import { TemplateLibrary } from '../statblocks/library/TemplateLibrary';
import { bookSummaries, removeBook, setBookProvider, upsertBook } from './apiBooks';
import { bookProvider } from '../books/bookProvider';
import { BookStore } from '../books/BookStore';
import { closeAssetManagers, openAssetManagerOn, type OpenAssetManager } from './apiAssetManager';
import { createTokens } from './apiCreateTokens';
import { editTokens } from './apiEditTokens';
import { rollApiDice, type RollOffMap } from './apiDice';
import { releaseHandoutWatches, showPlayerImage, watchHandouts } from './apiPlayerView';
import { handoutShown, takeBackHandout } from '../packages/components/player-window-bar/playerHandout';
import { collectionSummaries, createCollectionWithDialog, defaultCollectionId } from './apiCollections';
import { gameSystemSummaries } from './apiGameSystems';
import { createMap } from './apiMaps';
import { tokenRing } from './apiTokenRing';
import { createToken, listTokens, removeTokens, updateToken } from './apiTokens';
import { addRing, defaultRingId, listRings, removeRing, updateRing } from './apiRings';
import { setTokenColour } from './apiTokenColour';
import { measureRingPicture } from '../ringPanel/import/ringMeasurer';
import type { Measure } from '../ringPanel/import/importRings';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { AssetManagerShow, AssetManagerTabId, AtlasApi, BookProvider, CompanionSignIn, BookSummary, CollectionSummary, DiceRollOptions, EditedTokens, GameSystemSummary, Remove, SettingMount, TemplateSummary, PlaceOptions, TokenHandle, TokenMadeByGm, TokenMenuItem, TokenMove, TokenOverlay } from './apiTypes';
import { AtlasUnloaded, type Running } from './apiRunning';
import { API_VERSION, CURRENT_API } from './apiVersion';
import { signInCompanion } from './apiCompanions';
import { companions } from '../updates/companions/CompanionRegistry';
import { rollPieces } from '../tools/textRolls';
import { appearanceSettings, tokenMenuItems, tokenOverlays } from './extensionPoints';
import { INERT_SHEET, releaseStatblockSheets, showStatblockSheet } from './statblockSheet';
import { createTokenAccess, releaseMapWatches } from './tokenAccess';
import { overlayHost, releaseOverlayHosts, type OpenStartPage } from './viewOverlay';

export const API_READY_EVENT = 'atlas-vtt:api-ready';
export const API_UNLOAD_EVENT = 'atlas-vtt:api-unload';

const nothing: Remove = () => undefined;

/** The app while Atlas runs; null once it unloaded, when every call does nothing. */
export type ApiApp = () => App | null;

const runningOf = (app: ApiApp): Running => () => app() !== null;

/** What Atlas's plugin object does for the API: open the asset manager over the window, a start page, and off-map dice. */
export interface AtlasHosts {
  readonly openAssetManager: OpenAssetManager;
  readonly openStartPage: OpenStartPage;
  readonly rollOffMap?: RollOffMap;
  /** Finds a ring picture's opening; the worker Atlas's import uses where left out. */
  readonly measureRing?: Measure;
}

const resolvedNull = (): Promise<null> => Promise.resolve(null);
const resolved = (): Promise<void> => Promise.resolve();
const { freeze } = Object;

const NO_HOSTS: AtlasHosts = { openAssetManager: () => undefined, openStartPage: resolvedNull };

const unloaded = (): Promise<never> => Promise.reject(new AtlasUnloaded());

/** What plugins follow through `rings.onChange`, stopped when Atlas unloads. */
const ringWatches = new Set<Remove>();

/** Calls `listener` on every change of the rings; an error it throws is reported and harms nothing else. */
function watchRings(app: App, listener: unknown): Remove {
  if (typeof listener !== 'function') return nothing;
  const stopLibrary = RingLibrary.forApp(app).onChange(() => {
    try {
      (listener as () => void)();
    } catch (error) {
      console.error('[AtlasApi] A listener of rings.onChange failed:', error);
    }
  });
  const stop = (): void => {
    if (ringWatches.delete(stop)) stopLibrary();
  };
  ringWatches.add(stop);
  return stop;
}

/** An overlay as another plugin hands it in, copied so it cannot change under Atlas; `null` when it is not one. */
function readOverlay(value: unknown): TokenOverlay | null {
  if (typeof value !== 'object' || value === null) return null;
  const image: unknown = Reflect.get(value, 'image');
  const span: unknown = Reflect.get(value, 'span');
  if (typeof image !== 'string' || image === '' || typeof span !== 'number' || !Number.isFinite(span) || span <= 0) return null;
  return freeze({ image, span });
}

/** A menu row as another plugin hands it in, copied so it cannot change under Atlas; `null` when it is not one. */
function readMenuItem(value: unknown): TokenMenuItem | null {
  if (typeof value !== 'object' || value === null) return null;
  const title: unknown = Reflect.get(value, 'title');
  const icon: unknown = Reflect.get(value, 'icon');
  const onClick: unknown = Reflect.get(value, 'onClick');
  if (typeof title !== 'string' || title.trim() === '' || typeof onClick !== 'function') return null;
  return freeze({ title, onClick: onClick as TokenMenuItem['onClick'], ...(typeof icon === 'string' && icon !== '' ? { icon } : {}) });
}

function templateSummaries(app: App): readonly TemplateSummary[] {
  return freeze(TemplateLibrary.forApp(app).list().map((entry) => freeze({ id: entry.template.id, name: entry.name, builtIn: entry.builtIn })));
}

/** `call` with the app while Atlas runs; what `gone` answers once it unloaded. */
function whileRunning<A extends unknown[], R>(app: ApiApp, gone: () => R, call: (running: App, ...args: A) => R): (...args: A) => R {
  return (...args) => {
    const running = app();
    return running ? call(running, ...args) : gone();
  };
}

/**
 * As `whileRunning`, for a call that awaits: it gets the check that Atlas still runs, to put past each await
 * (`stillRunning`), and is answered as `gone` answers where Atlas unloaded during one.
 */
function awaitingWhileRunning<A extends unknown[], R>(app: ApiApp, gone: () => Promise<R>, call: (running: App, isRunning: Running, ...args: A) => Promise<R>): (...args: A) => Promise<R> {
  const isRunning = runningOf(app);
  return whileRunning(app, gone, async (running, ...args: A) => {
    try {
      return await call(running, isRunning, ...args);
    } catch (error) {
      if (error instanceof AtlasUnloaded) return gone();
      throw error;
    }
  });
}

/** The API object: frozen; what other plugins add goes when Atlas unloads (`registerAtlasApi`). */
export function createAtlasApi(app: App, running: ApiApp, atlasVersion: string, hosts: AtlasHosts = NO_HOSTS): AtlasApi {
  const tokenAccess = createTokenAccess(app);
  return freeze({
    apiVersion: API_VERSION,
    currentApi: CURRENT_API,
    atlasVersion,
    companions: freeze({
      signIn: whileRunning(running, (): Remove => nothing, (running, companion: CompanionSignIn) => signInCompanion(running, companion)),
    }),
    appearance: freeze({
      addSetting: whileRunning(running, (): Remove => nothing, (_app, mount: SettingMount) => (typeof mount === 'function' ? appearanceSettings.add(mount) : nothing)),
    }),
    tokens: freeze({
      addOverlay: whileRunning(running, (): Remove => nothing, (_app, overlay: TokenOverlay) => {
        const read = readOverlay(overlay);
        return read ? tokenOverlays.add(read) : nothing;
      }),
      addMenuItem: whileRunning(running, (): Remove => nothing, (_app, item: TokenMenuItem) => {
        const read = readMenuItem(item);
        return read ? tokenMenuItems.add(read) : nothing;
      }),
      list: whileRunning(running, (): readonly TokenHandle[] => freeze([]), () => tokenAccess.list()),
      cellSize: whileRunning(running, () => null, () => tokenAccess.cellSize()),
      onChange: whileRunning(running, (): Remove => nothing, (_app, listener: () => void) => tokenAccess.onChange(listener)),
      place: whileRunning(running, () => undefined, (_app, moves: readonly TokenMove[], options?: PlaceOptions) => tokenAccess.place(moves, options)),
      setColour: whileRunning(running, () => undefined, setTokenColour),
    }),
    rings: freeze({
      list: whileRunning(running, () => freeze([]), listRings),
      defaultId: whileRunning(running, () => null, defaultRingId),
      add: awaitingWhileRunning(running, unloaded, (app, isRunning, ring) => addRing(app, isRunning, hosts.measureRing ?? measureRingPicture, ring)),
      update: awaitingWhileRunning(running, unloaded, (app, isRunning, id, change) => updateRing(app, isRunning, hosts.measureRing ?? measureRingPicture, id, change)),
      remove: awaitingWhileRunning(running, resolved, removeRing),
      onChange: whileRunning(running, (): Remove => nothing, watchRings),
    }),
    statblocks: freeze({
      templates: whileRunning(running, (): readonly TemplateSummary[] => [], templateSummaries),
      sheet: whileRunning(running, () => INERT_SHEET, showStatblockSheet),
    }),
    gameSystems: freeze({
      list: whileRunning(running, (): readonly GameSystemSummary[] => [], gameSystemSummaries),
    }),
    collections: freeze({
      list: whileRunning(running, (): readonly CollectionSummary[] => [], collectionSummaries),
      defaultId: whileRunning(running, () => null, defaultCollectionId),
      createWithDialog: awaitingWhileRunning(running, resolvedNull, createCollectionWithDialog),
    }),
    libraryTokens: freeze({
      list: awaitingWhileRunning(running, unloaded, listTokens),
      create: awaitingWhileRunning(running, unloaded, createToken),
      update: awaitingWhileRunning(running, unloaded, updateToken),
      remove: awaitingWhileRunning(running, resolved, removeTokens),
      ring: tokenRing,
    }),
    libraryMaps: freeze({
      create: awaitingWhileRunning(running, unloaded, createMap),
    }),
    books: freeze({
      setProvider: whileRunning(running, (): Remove => nothing, (app, provider: BookProvider) => setBookProvider(app, runningOf(running), provider)),
      upsert: awaitingWhileRunning(running, unloaded, upsertBook),
      remove: awaitingWhileRunning(running, resolved, removeBook),
      list: awaitingWhileRunning(running, (): Promise<readonly BookSummary[]> => Promise.resolve([]), bookSummaries),
    }),
    assetManager: freeze({
      open: whileRunning(running, () => undefined, (_app, tab?: AssetManagerTabId, show?: AssetManagerShow) => openAssetManagerOn(hosts.openAssetManager, tab, show)),
      createTokens: awaitingWhileRunning(running, (): Promise<readonly (TokenMadeByGm | null)[]> => Promise.resolve([]), createTokens),
      editTokens: awaitingWhileRunning(running, (): Promise<EditedTokens> => Promise.resolve({ saved: false }), editTokens),
      close: whileRunning(running, () => undefined, closeAssetManagers),
    }),
    playerView: freeze({
      showImage: awaitingWhileRunning(running, unloaded, (app, isRunning, image: ArrayBuffer, name: string) => showPlayerImage(app, isRunning, image, name)),
      handoutShown: whileRunning(running, () => false, handoutShown),
      onHandoutChange: whileRunning(running, (): Remove => nothing, (_app, listener: () => void) => watchHandouts(listener)),
      takeBackHandout: whileRunning(running, () => undefined, takeBackHandout),
    }),
    views: freeze({
      overlayHost: awaitingWhileRunning(running, resolvedNull, (app, isRunning) => overlayHost(app, hosts.openStartPage, isRunning)),
    }),
    dice: freeze({
      roll: whileRunning(running, () => false, (app, formula: string, options?: DiceRollOptions) => rollApiDice(app, hosts.rollOffMap, formula, options)),
      rolls: (text: string) => rollPieces(String(text)),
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
    releaseHandoutWatches();
    appearanceSettings.clear();
    tokenOverlays.clear();
    tokenMenuItems.clear();
    companions.clear();
    for (const stop of [...ringWatches]) stop();
    bookProvider.clear();
    BookStore.release(app);
    plugin.api = undefined;
    app.workspace.trigger(API_UNLOAD_EVENT, api);
  });
  app.workspace.onLayoutReady(() => {
    if (running) app.workspace.trigger(API_READY_EVENT, api);
  });
}
