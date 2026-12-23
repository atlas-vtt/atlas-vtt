import type { GmMessage, MovedToken, MoveRefusedReason, PlayerDrag, PlayerDragCancel, PlayerMove } from '../protocol/index.ts';
import type { PlacedTokensState } from '../../stores/tokenStacking';
import type { TurnMovesDraft } from '../../stores/turnMovesSlice';
import type { ViewState } from '../../types/viewState';
import { checkMove, insideMap, MoveRate, refusalReason, samePlace, type MoveContext } from './moveCheck.ts';
import type { Point } from '../movement/index.ts';
import { landingOf, type Landing } from './landings.ts';
import { PlayerDrags } from './playerDrags.ts';
import type { ArtFloors } from '../../levels/levelSurfaces';
import { fallsShort, movedOn, putDown } from './playerWays.ts';
import { mapTokens } from '../../tokens/offMap';
import { heldOnWindow } from '../../playerMoves/heldOnWindow';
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
  artFloors?(): ArtFloors | undefined;
  send(body: GmMessage, to: string): void;
  now(): number;
  setTimer(run: () => void, ms: number): number;
  clearTimer(timer: number): void;
}

/** A move held while the GM drags: who sent it, with which others (`group`, by GM id), and where the token stood then, before the GM took it where it is one the GM holds. */
interface Waiting {
  readonly from: string;
  readonly scene: string;
  readonly move: MovedToken;
  readonly group: ReadonlySet<string>;
  readonly x: number;
  readonly y: number;
}

/** A move the checks took: its token by GM id. */
interface TakenMove {
  readonly tokenId: string;
  readonly move: MovedToken;
}

/**
 * Players' moves of their own tokens. A drag is followed live (`PlayerDrags`) and its drop ends it.
 * A drop without a drag under way is checked (`checkMove`, a rate per player), then put down as the
 * GM's drop puts tokens down (`placeTokens`: the place and on top of the others; `dropPlace`: where
 * the scene's grid snaps it), one undo step per move; on a lit scene a token stops before the first
 * wall in its way and ends on a place it reaches, and its sender hears where. Everyone sees it
 * through the token list. While the GM holds tokens (a write would join the GM's drag in one undo
 * step) a move waits, and is taken once the GM's drag has closed, unless the GM moved that token
 * meanwhile. So it does while tokens are dragged on the player window, but a move of a token held
 * there is refused. A refused move tells its sender where the token stays.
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

  /** The way of each token a player drags now, by GM token id (`PlayerDrags.ways`). */
  dragWays(): ReadonlyMap<string, readonly Point[]> {
    return this.drags.ways();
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

  /** A drop, or a step of the keys: of one token, or of several that move together, which are each checked by themselves. One undo step, and none where all are refused. */
  receive(from: string, move: PlayerMove): void {
    const { scene } = move;
    const group = [move, ...(move.with ?? [])];
    if (!this.rate.take(from, this.ports.now()) || !playable(this.store.getState())) return group.forEach((token) => this.refuse(from, scene, token));
    const listed = this.ports.context(from);
    const named = new Set(group.flatMap(({ id }) => listed.listedToken(id) ?? []));
    this.drags.together(() => {
      const dropped = this.drags.drop(from, scene, group);
      for (const token of group) {
        const drop = dropped.get(token.id);
        if (drop !== undefined && (drop.at === null || !samePlace(drop.at, token))) this.refuse(from, scene, token, drop.reason);
      }
      this.receiveSteps(from, scene, group.filter(({ id }) => !dropped.has(id)), named);
    });
  }

  /** Moves that end no drag: taken now, or once the GM lets go of the tokens they hold. */
  private receiveSteps(from: string, scene: string, moves: readonly MovedToken[], group: ReadonlySet<string>): void {
    const state = this.store.getState();
    const context = this.context(state, from);
    const waits = this.drags.gmHolds(state);
    const taken: TakenMove[] = [];
    for (const move of moves) {
      const verdict = checkMove(from, { scene, ...move }, context);
      if (!verdict.ok) this.refuse(from, scene, move, refusalReason(verdict));
      else if (heldOnWindow(this.store, verdict.tokenId)) this.refuse(from, scene, move);
      else if (waits) this.wait(verdict.tokenId, { from, scene, move, group });
      else taken.push({ tokenId: verdict.tokenId, move });
    }
    this.apply(from, scene, taken, group);
  }

  private wait(tokenId: string, waiting: Omit<Waiting, 'x' | 'y'>): void {
    const earlier = this.waiting.get(tokenId);
    if (earlier !== undefined && earlier.from !== waiting.from) this.refuse(earlier.from, earlier.scene, earlier.move);
    const { heldTokens, objects } = this.store.getState();
    // A drag is written as it goes: a place on its way is not where the token stood
    const stood = heldTokens[tokenId] ?? mapTokens(objects)[tokenId];
    this.waiting.set(tokenId, { ...waiting, x: stood?.x ?? Number.NaN, y: stood?.y ?? Number.NaN });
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
    // What was sent together is taken together
    for (const group of new Set(waiting.map((move) => move.group))) this.take(waiting.filter((move) => move.group === group));
  }

  /** Takes moves of one message that waited, each unless its token was moved meanwhile. */
  private take(waited: readonly Waiting[]): void {
    const state = this.store.getState();
    const taken = waited.flatMap(({ from, scene, move, x, y }): TakenMove[] => {
      const verdict = playable(state) ? checkMove(from, { scene, ...move }, this.context(state, from)) : null;
      const token = verdict?.ok === true ? mapTokens(state.objects)[verdict.tokenId] : undefined;
      if (verdict?.ok === true && token?.x === x && token.y === y) return [{ tokenId: verdict.tokenId, move }];
      this.refuse(from, scene, move, verdict === null ? undefined : refusalReason(verdict));
      return [];
    });
    const [first] = waited;
    if (first !== undefined) this.apply(first.from, first.scene, taken, first.group);
  }

  /**
   * Puts tokens down where their moves take them, in one write: where the GM's own drop would put
   * them coming from the move's place, or from before the first wall on the way there, and no farther
   * than they may still go (`movedOn`, `putDown`), with those that follow them (`landingOf`). Their
   * sender hears where one stays when that is not the place they sent; nothing is written for one
   * that stays where it is.
   */
  private apply(from: string, scene: string, moves: readonly TakenMove[], group: ReadonlySet<string>): void {
    if (moves.length === 0) return;
    const state = this.store.getState();
    const context = this.context(state, from);
    const held = new Set([...group, ...this.drags.tokenIds()]);
    const landings: Landing[] = [];
    const missed: (readonly [MovedToken, MoveRefusedReason | undefined])[] = [];
    for (const { tokenId, move } of moves) {
      const token = context.tokens[tokenId];
      const down = token === undefined ? null : putDown(context, state, token, movedOn(context, state, token, null, move));
      const arrived = down !== null && samePlace(down.at, move);
      if (!arrived) missed.push([move, token !== undefined && fallsShort(context, state, token, null, move) ? 'limit' : undefined]);
      if (token !== undefined && down !== null && (arrived || down.at.x !== token.x || down.at.y !== token.y)) landings.push(landingOf(context, state, token, down, held));
    }
    if (landings.length > 0) this.drags.land(landings);
    for (const [move, reason] of missed) this.refuse(from, scene, move, reason);
  }

  /**
   * Tells the sender the move was not taken, with the token's place where their picture lists it, and
   * `turn` where the token may move only on its turn, `paused` while the GM paused play and `limit`
   * where its turn's movement is used up; every
   * other refusal names no reason.
   */
  private refuse(from: string, scene: string, move: MovedToken, reason?: MoveRefusedReason): void {
    const state = this.store.getState();
    const context = this.context(state, from);
    const tokenId = context.scene === scene ? context.listedToken(move.id) : undefined;
    const token = tokenId === undefined ? undefined : mapTokens(state.objects)[tokenId];
    const seen = token !== undefined && !hiddenFromPlayers(token) && insideMap(token.x, token.y, null);
    this.ports.send({ t: 'move-refused', scene, id: move.id, x: seen ? token.x : null, y: seen ? token.y : null, ...(reason ? { reason } : {}) }, from);
  }

  private context(state: MoveState, from: string): MoveContext {
    return { ...this.ports.context(from), tokens: mapTokens(state.objects) };
  }
}
