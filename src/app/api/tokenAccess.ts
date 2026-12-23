import type { App } from 'obsidian';
import { remoteMapView } from '../soundRemote/remoteMapView';
import { levelObjects } from '../levels/levelObjects';
import type { ViewAtlasStore } from '../storeFactory';
import { runHistoryTransaction, runUntracked } from '../stores/history';
import { mapTokens } from '../tokens/offMap';
import type { TokenEntity } from '../types';
import type { PlaceOptions, Remove, TokenHandle, TokenMove } from './apiTypes';
import { lookSummary } from './apiLooks';
import { tokenMenuItems } from './extensionPoints';

/**
 * The map a companion reads and moves: the one the GM has in front, the same
 * one the sound remote acts on. A companion follows the GM rather than naming
 * a map, so switching tabs switches what it drives without it being told.
 */
export function storeOf(app: App): ViewAtlasStore | null {
  return remoteMapView(app.workspace)?.getStore() ?? null;
}

/** A token's nameplate name; a plain token has none, and a character may have an empty one. */
function nameOf(token: TokenEntity): string {
  if (token.kind !== 'character') return '';
  return token.name || token.statblockName || '';
}

/** The tokens the GM sees: on the level shown, and not kept beside the map, where a position means nothing. */
export function shownTokens(store: ViewAtlasStore): Readonly<Record<string, TokenEntity>> {
  return mapTokens(levelObjects(store.getState()));
}

function handleOf(token: TokenEntity): TokenHandle {
  return Object.freeze({
    id: token.id, name: nameOf(token), x: token.x, y: token.y, imagePath: token.imagePath,
    ...(token.assetId !== undefined && { assetId: token.assetId }), look: lookSummary(token.look), ringColour: token.ringColor ?? null,
  });
}

function handlesOf(store: ViewAtlasStore | null): readonly TokenHandle[] {
  if (!store) return [];
  return Object.values(shownTokens(store)).map(handleOf);
}

/** A row another plugin added to a token's menu (`AtlasApi.tokens.addMenuItem`), ready to draw and run. */
export interface CompanionMenuRow {
  readonly id: string;
  readonly label: string;
  readonly icon: string | undefined;
  run(): void;
}

/**
 * The rows other plugins added to the menu of `token`, acting on `targets` of `tokens`. A row hands its plugin the
 * tokens as they are when it is chosen; a plugin that throws is reported and takes nothing else down with it.
 */
export function companionMenuRows(tokens: () => Readonly<Record<string, TokenEntity>>, token: TokenEntity, targets: readonly string[]): CompanionMenuRow[] {
  return tokenMenuItems.list().map((item, index) => ({
    id: `companion-${index}`,
    label: item.title,
    icon: item.icon,
    run: (): void => {
      const now = tokens();
      try {
        item.onClick(handleOf(now[token.id] ?? token), Object.freeze(targets.flatMap((id) => (now[id] ? [handleOf(now[id])] : []))));
      } catch (error: unknown) {
        console.error(`[AtlasApi] The menu row "${item.title}" of another plugin failed:`, error);
      }
    },
  }));
}

/**
 * A move a companion asked for, with anything unusable left out: an id the map
 * does not show, or a coordinate that is not a finite number. A companion
 * reading positions off hardware can produce either while it is starting up or
 * losing sight of something, and neither should reach the store.
 */
function usableMoves(store: ViewAtlasStore, moves: readonly TokenMove[]): { id: string; x: number; y: number }[] {
  const tokens = shownTokens(store);
  const out: { id: string; x: number; y: number }[] = [];
  for (const move of moves) {
    // An own key only: `__proto__` or `constructor` would reach the objects every object inherits from.
    if (typeof move.id !== 'string' || !Object.hasOwn(tokens, move.id)) continue;
    if (!Number.isFinite(move.x) || !Number.isFinite(move.y)) continue;
    out.push({ id: move.id, x: move.x, y: move.y });
  }
  return out;
}

/**
 * Subscribes to the GM's map, and to which map that is.
 *
 * Two subscriptions, because either can change under a companion: the store's
 * own state, and the view the store belongs to. The workspace tells us the
 * second; on every workspace event the store is looked up again and, where it
 * is a different one, resubscribed to. Without that a companion would go on
 * watching the map the GM left.
 */
const watches = new Set<Remove>();

function watch(app: App, listener: () => void): Remove {
  let store = storeOf(app);
  let unsubscribeStore = store?.subscribe(listener);
  const resubscribe = (): void => {
    const next = storeOf(app);
    if (next === store) return;
    unsubscribeStore?.();
    store = next;
    unsubscribeStore = store?.subscribe(listener);
    listener();
  };
  const events = [
    app.workspace.on('active-leaf-change', resubscribe),
    app.workspace.on('layout-change', resubscribe),
  ];
  const stop = (): void => {
    if (!watches.delete(stop)) return;
    unsubscribeStore?.();
    for (const event of events) app.workspace.offref(event);
  };
  watches.add(stop);
  return stop;
}

/** Ends every `map.onChange` watch, when Atlas unloads. */
export function releaseMapWatches(): void {
  for (const stop of [...watches]) stop();
}

/** The token half of `AtlasApi`, over the map the GM has in front. */
export function createTokenAccess(app: App): {
  list: () => readonly TokenHandle[];
  cellSize: () => number | null;
  onChange: (listener: () => void) => Remove;
  place: (moves: readonly TokenMove[], options?: PlaceOptions) => void;
} {
  return {
    list: () => handlesOf(storeOf(app)),
    cellSize: () => storeOf(app)?.getState().grid?.size ?? null,
    onChange: (listener: () => void): Remove => {
      if (typeof listener !== 'function') return () => undefined;
      return watch(app, listener);
    },
    place: (moves: readonly TokenMove[], options?: PlaceOptions): void => {
      const store = storeOf(app);
      if (!store || !Array.isArray(moves) || moves.length === 0) return;
      const usable = usableMoves(store, moves);
      if (usable.length === 0) return;
      const apply = (): void => { store.getState().setTokenPositions(usable); };
      // While it is still moving the position is applied and not recorded:
      // a companion feeding one many times a second would otherwise leave a
      // step per frame in the history and cost a write for each.
      if (options?.moving) runUntracked(store, apply);
      else runHistoryTransaction(store, apply);
    },
  };
}
