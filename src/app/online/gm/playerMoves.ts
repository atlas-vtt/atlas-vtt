import type { GmMessage, MoveRefusedReason, PlayerDrag, PlayerDragCancel, PlayerMove } from '../protocol/index.ts';
import { placeTokens, type PlacedTokensState } from '../../stores/tokenStacking';
import { countTurnMoveIn, type TurnMovesDraft } from '../../stores/turnMovesSlice';
import type { ViewState } from '../../types/viewState';
import { checkMove, dropPlace, insideMap, MoveRate, refusalReason, samePlace, type MoveContext } from './moveCheck.ts';
import { PlayerDrags } from './playerDrags.ts';
import { mapTokens } from '../../tokens/offMap';
import { hiddenFromPlayers } from '../../perception/framePerception';
import { playable, type SceneLoad } from './atlasView.ts';

/** What player moves read and write of an Atlas tab's store. */
export type MoveState = PlacedTokensState & TurnMovesDraft & Pick<ViewState, 'objects' | 'grid' | 'isDragging' | 'heldTokens'> & SceneLoad;

export interface MoveStore {
  getState(): MoveState;
  /** A write as the GM's own: Atlas's history records it as one undo step. */
  setState(recipe: (draft: MoveState) => void): void;
}

export interface PlayerMovePorts {
  /** The shared scene, the token list of the picture player `from` sees, the owners and the map's size, as they are now. */
  context(from: string): Omit<MoveContext, 'tokens'>;
  send(body: GmMessage, to: string): void;
  now(): number;
  setTimer(run: () => void, ms: number): number;
  clearTimer(timer: number): void;
}

/** A move held while the GM drags: who sent it, and where the token stood then. */
interface Waiting {
  readonly from: string;
  readonly move: PlayerMove;
  readonly x: number;
  readonly y: number;
}

/**
 * Players' moves of their own tokens. A drag is followed live (`PlayerDrags`) and its drop ends it.
 * A drop without a drag under way is checked (`checkMove`, a rate per player), then put down as the
 * GM's drop puts tokens down (`placeTokens`: the place and on top of the others; `dropPlace`: where
 * the scene's grid snaps it), one undo step per move; on a lit scene a token stops before the first
 * wall in its way and ends on a place it reaches, and its sender hears where. Everyone sees it
 * through the token list. While the GM holds tokens (a write would join the GM's drag in one undo
 * step) a move waits, and is taken once the GM's drag has closed, unless the GM moved that token
 * meanwhile. A refused move tells its sender where the token stays.
 */
export class PlayerMoves {
  private readonly store: MoveStore;
  private readonly ports: PlayerMovePorts;
  private readonly rate = new MoveRate();
  /** The last waiting move of each token, by GM id. */
  private readonly waiting = new Map<string, Waiting>();
  private readonly drags: PlayerDrags;
  private timer: number | undefined;

  constructor(store: MoveStore, ports: PlayerMovePorts) {
    this.store = store;
    this.ports = ports;
    this.drags = new PlayerDrags(store, { ...ports, context: (state, from) => this.context(state, from) });
  }

  /** The store changed: drags the GM's own hold took over end, and moves held for the GM's drag are taken once it closed. */
  storeChanged(state: MoveState): void {
    this.drags.storeChanged(state);
    if (this.waiting.size > 0 && !this.drags.gmHolds(state)) this.schedule();
  }

  /** Whether the GM is pressing or dragging tokens (`PlayerDrags.gmHolds`). */
  gmHolds(state: MoveState): boolean {
    return this.drags.gmHolds(state);
  }

  /** A drag message: the token follows the player's pointer on the GM's map. */
  drag(from: string, drag: PlayerDrag): void {
    this.drags.receive(from, drag);
  }

  /** Where each token a player drags now was taken from, by GM token id. */
  dragStarts(): ReadonlyMap<string, { readonly x: number; readonly y: number }> {
    return this.drags.starts();
  }

  /** The player whose drag holds a token (by GM token id), or undefined while no player drags it. */
  draggerOf(tokenId: string): string | undefined {
    return this.drags.draggerOf(tokenId);
  }

  /** The player let go of a drag without a drop: the token goes back, with no undo step. */
  dragCancel(from: string, cancel: PlayerDragCancel): void {
    this.drags.cancel(from, cancel);
  }

  /** A player left: their drags end with the tokens where they are. */
  playerLeft(player: string): void {
    this.drags.playerLeft(player);
  }

  /** The shared scene changed: drags of the last one end where their tokens are. */
  sceneChanged(): void {
    this.drags.stop();
  }

  stop(): void {
    this.drags.stop();
    if (this.timer !== undefined) this.ports.clearTimer(this.timer);
    this.timer = undefined;
    this.waiting.clear();
  }

  receive(from: string, move: PlayerMove): void {
    const state = this.store.getState();
    if (!this.rate.take(from, this.ports.now()) || !playable(state)) return this.refuse(from, move);
    const dropped = this.drags.drop(from, move);
    if (dropped === 'turn' || dropped === 'paused') return this.refuse(from, move, dropped);
    if (dropped !== null) return dropped !== false && samePlace(dropped, move) ? undefined : this.refuse(from, move);
    const verdict = checkMove(from, move, this.context(state, from));
    if (!verdict.ok) return this.refuse(from, move, refusalReason(verdict));
    if (!this.drags.gmHolds(state)) return this.apply(from, verdict.tokenId, move);
    const earlier = this.waiting.get(verdict.tokenId);
    if (earlier !== undefined && earlier.from !== from) this.refuse(earlier.from, earlier.move);
    const token = mapTokens(state.objects)[verdict.tokenId];
    this.waiting.set(verdict.tokenId, { from, move, x: token?.x ?? Number.NaN, y: token?.y ?? Number.NaN });
  }

  /** Takes the waiting moves once the GM's write that let go has finished (its listeners run inside the drag's undo step). */
  private schedule(): void {
    if (this.timer !== undefined) return;
    this.timer = this.ports.setTimer(() => {
      this.timer = undefined;
      this.flush();
    }, 0);
  }

  private flush(): void {
    const state = this.store.getState();
    if (this.drags.gmHolds(state)) return;
    const waiting = [...this.waiting.values()];
    this.waiting.clear();
    for (const { from, move, x, y } of waiting) {
      const now = this.store.getState();
      const verdict = playable(now) ? checkMove(from, move, this.context(now, from)) : null;
      const token = verdict?.ok === true ? mapTokens(now.objects)[verdict.tokenId] : undefined;
      if (verdict?.ok !== true || token === undefined || token.x !== x || token.y !== y) this.refuse(from, move, verdict === null ? undefined : refusalReason(verdict));
      else this.apply(from, verdict.tokenId, move);
    }
  }

  /**
   * Puts the token down where the move takes it: where the GM's own drop would put it coming from
   * the move's place, or from before the first wall on the way there (`dropPlace`). Its sender hears
   * where it stays when that is not the place they sent, and nothing is written when a wall keeps it
   * where it is.
   */
  private apply(from: string, tokenId: string, move: PlayerMove): void {
    const state = this.store.getState();
    const token = mapTokens(state.objects)[tokenId];
    const context = this.context(state, from);
    const at = token === undefined ? move : dropPlace(context, state, token, move);
    if (at === null) return this.refuse(from, move);
    const stopped = !samePlace(at, move);
    // Counted in the move's own write, so undoing the move gives the distance back, as the GM's own drop does
    const moved = token === undefined ? null : context.turnMove?.(tokenId, token, at) ?? null;
    // A token put down on stairs goes to the level they lead to, and its player's picture follows it there
    if (!stopped || at.x !== token?.x || at.y !== token.y) this.store.setState((draft) => {
      placeTokens(draft, [{ id: tokenId, x: at.x, y: at.y }]);
      if (moved !== null) countTurnMoveIn(draft, [tokenId], moved);
    });
    if (stopped) this.refuse(from, move);
  }

  /**
   * Tells the sender the move was not taken, with the token's place where their picture lists it, and
   * `turn` where the token may move only on its turn and `paused` while the GM paused play; every
   * other refusal names no reason.
   */
  private refuse(from: string, move: PlayerMove, reason?: MoveRefusedReason): void {
    const state = this.store.getState();
    const context = this.context(state, from);
    const tokenId = context.scene === move.scene ? context.listedToken(move.id) : undefined;
    const token = tokenId === undefined ? undefined : mapTokens(state.objects)[tokenId];
    const seen = token !== undefined && !hiddenFromPlayers(token) && insideMap(token.x, token.y, null);
    this.ports.send({ t: 'move-refused', scene: move.scene, id: move.id, x: seen ? token.x : null, y: seen ? token.y : null, ...(reason ? { reason } : {}) }, from);
  }

  private context(state: MoveState, from: string): MoveContext {
    return { ...this.ports.context(from), tokens: mapTokens(state.objects) };
  }
}
