import type { ShownRollToken } from '../../services/playerRollSource';
import type { TokenEntity } from '../../types';
import type { ViewState } from '../../types/viewState';
import { textForPlayers } from '../../services/noteText/noteText';

/** The view type of Atlas's map tabs; a test holds it to the vendor's `ATLAS_VIEW_TYPE`. */
export const ATLAS_VIEW_TYPE = 'atlas-vtt';
/** The view type of Atlas's local player window; a test holds it to the vendor's `LOCAL_PLAYER_VIEW_TYPE`. */
export const LOCAL_PLAYER_VIEW_TYPE = 'atlas-vtt-local-player';

/** A scene's load, and whether the shared store holds players on the last state of it they saw (`PresentedStore`). */
export type SceneLoad = Pick<ViewState, 'mapLoaded' | 'isMapLoading'> & { readonly held?: true };

/** The part of an Atlas map tab's store the companion reads. */
export type SceneState = Pick<ViewState, 'mapPath' | 'background' | 'lighting' | 'objects' | 'grid' | 'heldTokens' | 'exploredMask' | 'exploredEdits' | 'isDragging' | '_audioDirty'>
  & Partial<Pick<ViewState, 'tokenSettings' | 'levels' | 'viewedLevel' | 'exploredMasks' | 'exploredForgotten' | 'levelAlignments' | 'isPlayerView' | 'weather' | 'fogLook'>> & SceneLoad;

/** Whether players may be shown `state`: its scene loaded, and players not held on the last state of it they saw. */
export function playable(state: SceneLoad): boolean {
  return state.mapLoaded && !state.isMapLoading && state.held !== true;
}

/**
 * What the companion asks of an Atlas tab's renderer (`PixiRendererOrchestrator`): the tokens the
 * players' frame of a scene shows (not hidden, seen, not under fog) and the grid they are sized by.
 */
export interface PlayerTokenSource {
  playerRollTokens(mapPath: string, tokenIds?: readonly string[]): ReadonlyMap<string, ShownRollToken>;
  /** The GM ids of the tokens the players' frame shows, when a caller needs only membership without roll-token faces. */
  seenTokenIds?(mapPath: string): ReadonlySet<string>;
  getGridOptions(): { readonly size: number } | null;
}

/** An Atlas map tab's store, as far as the shares use it: what it holds, and writes. */
export interface SceneStore {
  getState(): SceneState;
  /** A write through Atlas's own middleware (immer and history): one undo step. */
  setState(recipe: (draft: SceneState) => void): void;
  /** Whether the GM's view shows what this store holds (a floor's store: that floor); unset, it does. */
  shown?(): boolean;
}

/** A store that tells of its changes: Atlas's own, and the presented scene's (`PresentedStore`). */
export interface ObservedStore extends SceneStore {
  flushStorage?(required?: string): Promise<void>;
  subscribe(listener: (state: SceneState) => void): () => void;
}

/** The ids of the tokens selected in a scene, in the order they were selected. */
export function selectedTokenIds(state: SceneState & Partial<Pick<ViewState, 'selectedIds'>>): string[] {
  return (state.selectedIds ?? []).filter((id) => Object.hasOwn(state.objects.tokens, id));
}

/** What the GM calls a token, as players may read it: a character's name, else its artwork's file name. */
export function tokenLabel(token: TokenEntity): string {
  const names = token.kind === 'character' ? [token.name, token.statblockName] : [];
  const name = names.map((each) => textForPlayers(each ?? '', 'a token').trim()).find((each) => each !== '');
  if (name !== undefined) return name;
  const file = token.imagePath.split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
  return textForPlayers(file, 'a token') || 'Unnamed token';
}

/** An Atlas tab's store and the map path its player tokens are kept by. */
export interface WorkScene {
  readonly store: SceneStore;
  readonly mapPath: string;
}

/** A store with its map path, or null while it shows no map. */
export function workScene(store: SceneStore | null): WorkScene | null {
  const mapPath = store?.getState().mapPath ?? null;
  return store === null || mapPath === null ? null : { store, mapPath };
}
