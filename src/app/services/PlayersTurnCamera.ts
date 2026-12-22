import type { StoreApi } from 'zustand';
import { followedToken } from '../initiative/followTurn';
import { actsUnseen, fightForPlayers } from '../initiative/playersFight';
import { panOf, type PanFrom } from '../pixi/tokenFocus';
import type { ResourceDefinition } from '../resources/resourceTypes';
import type { ViewAtlasState } from '../storeFactory';
import type { PlayerCameraState } from '../types/playerCamera';
import type { Size } from '../types/playerFrame';
import type { PlayerCamera, PlayerCameraEvent } from './playerCamera';
import type { PlayerOverlay } from './PlayerSceneOverlay';

/** The player window's camera, as the turn moves it. */
export interface TurnCameraPorts {
  camera(): PlayerCamera;
  /** The GM's camera now. */
  view(): PlayerCameraState | undefined;
  screen(): Size | undefined;
  move(event: PlayerCameraEvent): void;
  resources(mapPath: string | null): readonly ResourceDefinition[];
}

/**
 * Keeps players who follow the GM's view where they are while somebody hidden from them acts: the
 * GM's view goes to whose turn it is, and theirs would end on an empty spot. As the next turn they
 * see begins, theirs goes to its token with the GM's. Whatever the GM looks at in between stays the
 * GM's, also through turns of combatants without a token, which move no view.
 */
export class PlayersTurnCamera implements PlayerOverlay {
  private store: StoreApi<ViewAtlasState> | null = null;
  private mapPath: string | null = null;
  private stop: (() => void) | null = null;

  constructor(private readonly ports: TurnCameraPorts) {}

  mount(): void {}

  present(store: StoreApi<ViewAtlasState>): void {
    this.releaseSource();
    this.store = store;
    this.mapPath = store.getState().mapPath;
    this.stop = store.subscribe((state) => this.look(state));
    this.look(store.getState());
  }

  releaseSource(): void {
    this.stop?.();
    this.stop = null;
    this.store = null;
  }

  /** The fight goes on while the GM shows another floor, as for a creature hidden there: it is followed further. */
  hold(): void {}

  destroy(): void {
    this.releaseSource();
  }

  private look(state: ViewAtlasState): void {
    if (state.isMapLoading || state.mapPath !== this.mapPath) return;
    const { kept, glide } = this.ports.camera();
    const under = glide?.follows === true;
    if (actsUnseen(state)) {
      if (!kept || under) this.ports.move({ type: 'turn-hidden' });
      return;
    }
    const view = kept && !under ? this.ports.view() : undefined;
    const screen = this.ports.screen();
    if (!kept || !view || !screen) return;
    const way = this.wayOn(state, kept, view, screen);
    if (way) this.ports.move({ type: 'turn-seen', ...way });
  }

  /** Where the GM's view goes from `view` as the turn on show begins, and how long both take; null while no token has it. */
  private wayOn(state: ViewAtlasState, kept: PlayerCameraState, view: PlayerCameraState, screen: Size): { readonly to: PlayerCameraState; readonly ms: number } | null {
    const from = ({ centerX, centerY, scale }: PlayerCameraState): PanFrom => ({ center: { x: centerX, y: centerY }, scale, screenWidth: screen.width, screenHeight: screen.height });
    const gridSize = state.grid?.size ?? 70;
    const fight = fightForPlayers(state);
    if (!fight.isActive) return { to: view, ms: panOf(from(kept), { x: view.centerX, y: view.centerY, size: 1 }, gridSize)?.time ?? 0 };
    const token = followedToken({ ...state, initiative: fight }, () => true, this.ports.resources(state.mapPath));
    if (!token) return null;
    const pan = panOf(from(view), token, gridSize);
    const scale = pan?.scale ?? view.scale;
    const to = pan ? { centerX: token.x, centerY: token.y, scale, width: screen.width / scale, height: screen.height / scale } : view;
    return { to, ms: Math.max(pan?.time ?? 0, panOf(from(kept), token, gridSize)?.time ?? 0) };
  }
}
