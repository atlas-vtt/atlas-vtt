import type { MovedToken, MoveRefusedReason, PlayerDrag, PlayerDragCancel } from '../protocol/index.ts';
import { placeTokens } from '../../stores/tokenStacking';
import { countTurnMoveIn } from '../../stores/turnMovesSlice';
import { wayPath, type Point, type WayStep } from '../movement/index.ts';
import { DragStep } from './dragStep.ts';
import { checkMove, MoveRate, refusalReason, type MoveContext } from './moveCheck.ts';
import type { MoveState, MoveStore } from './playerMoves.ts';
import { cameAlong, movedOn, putDown, settled, type Follower } from './playerWays.ts';
import { mapTokens, sceneTokens } from '../../tokens/offMap';
import { playable } from './atlasView.ts';

/** Drag messages a player may send: a burst of 40, then 40 a second (the browser sends about 30). */
export const DRAG_BURST = 40;
export const DRAGS_PER_SECOND = 40;
/** How long a drag lasts without word from its player before the GM drops the token where it is. */
export const DRAG_IDLE_MS = 3_000;

export interface PlayerDragPorts {
  /** The shared scene, its list, owners and map, with the tokens as the store holds them now. */
  context(state: MoveState, from: string): MoveContext;
  now(): number;
  setTimer(run: () => void, ms: number): number;
  clearTimer(timer: number): void;
  /** How fast a player may send drag messages; without it as fast as `DRAG_BURST` and `DRAGS_PER_SECOND` say. */
  readonly rate?: MoveRate;
}

/** A player's drag the GM follows: whose, which token (by GM id and by the id the player knows), where it was taken from, and its way since. */
interface LiveDrag {
  readonly from: string;
  readonly alias: string;
  readonly tokenId: string;
  readonly start: Point;
  way: WayStep | null;
  /** The tokens that come along behind it, by GM id: where each was taken from. */
  readonly followers: Map<string, Point>;
  lastAt: number;
}

/** Where a drag ended: its token's place and the way it took there. */
interface Ending {
  readonly at: Point;
  readonly path: readonly Point[];
}

/** How a drop ended a drag: where it put the token, or why it was refused (false for no reason the player is told). */
export type Dropped = Point | false | MoveRefusedReason;

const key = (from: string, tokenId: string): string => `${from}\n${tokenId}`;
/** Moves tokens of a store draft to places, those that are there. */
function putAll(tokens: Record<string, { x: number; y: number }>, places: readonly { readonly id: string; readonly at: Point }[]): void {
  for (const { id, at } of places) {
    const token = tokens[id];
    if (token === undefined) continue;
    token.x = at.x;
    token.y = at.y;
  }
}

/**
 * Players' drags of their own tokens, followed live on the GM's map as Atlas's own drag runs: the
 * first drag message holds the token and opens a history transaction (`DragStep`), each further one
 * moves it through the store, and the drop puts it
 * down on top (`placeTokens`) and closes the transaction, so the whole drag is one undo step. Drags of
 * several players at once share one step, and so do the tokens one player drags together. On a lit
 * scene every message and the drop move the token from where it is up to the first wall in the way,
 * so a drag never takes it through a wall or a closed door; between messages it follows the pointer
 * freely, as far as it may still go where the GM limits that (`movedOn`), and the drop puts it where
 * the GM's own drop would (`putDown`: snapped by the scene's grid, on a place it reaches). The
 * tokens that follow a dragged one come along behind on its way (`cameAlong`). A drag
 * the GM takes over (by holding any token), one whose scene unloads, whose player leaves or stops
 * sending, or that the checks refuse, ends at once: the token stays where it is (put down as a drop
 * would, when its player left or stopped sending), or goes back where it was taken from when refused
 * or cancelled.
 */
export class PlayerDrags {
  private readonly store: MoveStore;
  private readonly ports: PlayerDragPorts;
  private readonly rate: MoveRate;
  /** The drags under way, by GM token id. */
  private readonly live = new Map<string, LiveDrag>();
  /** Drags the GM took over, by player and token: the rest of that drag, and its drop, are not taken. */
  private readonly taken = new Set<string>();
  private readonly step: DragStep;
  private idle: number | undefined;

  constructor(store: MoveStore, ports: PlayerDragPorts) {
    this.store = store;
    this.ports = ports;
    this.step = new DragStep(store);
    this.rate = ports.rate ?? new MoveRate(DRAG_BURST, DRAGS_PER_SECOND);
  }

  /** Whether the GM is pressing or dragging tokens: the players' drags then wait. */
  gmHolds(state: MoveState): boolean {
    if (state.isDragging) return true;
    return this.live.size > 0 ? !this.step.owns(state) : Object.keys(state.heldTokens).length > 0;
  }

  /** The way of each token under a drag, by GM token id: from where it was taken, through its corners, to where it would land. */
  ways(): Map<string, readonly Point[]> {
    return new Map([...this.live.values()].flatMap(({ tokenId, way }) => (way === null ? [] : [[tokenId, wayPath(way.way)] as const])));
  }

  /** The player whose drag holds a token or brings it along (by GM token id), or undefined while none does. */
  draggerOf(tokenId: string): string | undefined {
    return this.live.get(tokenId)?.from ?? [...this.live.values()].find(({ followers }) => followers.has(tokenId))?.from;
  }

  /** A drag message: starts or moves the player's drag of each token it names, or ends it where the token may no longer be theirs. */
  receive(from: string, drag: PlayerDrag): void {
    const state = this.store.getState();
    if (!this.rate.take(from, this.ports.now()) || !playable(state) || this.gmHolds(state)) return;
    const group = [drag, ...(drag.with ?? [])];
    const listed = this.ports.context(state, from);
    const moved = new Set(group.flatMap(({ id }) => listed.listedToken(id) ?? []));
    for (const token of group) this.moveOn(from, drag.scene, token, moved);
  }

  private moveOn(from: string, scene: string, moved: MovedToken, group: ReadonlySet<string>): void {
    const state = this.store.getState();
    const live = this.find(from, moved.id);
    const context = this.context(state, from, live);
    const verdict = checkMove(from, { scene, ...moved }, context);
    if (!verdict.ok) {
      if (verdict.reason !== 'place' && live !== undefined) this.end([live], 'back');
      return;
    }
    if (this.taken.has(key(from, verdict.tokenId))) return;
    const token = mapTokens(state.objects)[verdict.tokenId];
    if (token === undefined) return;
    if (live === undefined) {
      // One that came along behind another is taken by itself now.
      for (const other of this.live.values()) other.followers.delete(verdict.tokenId);
      const start = { x: token.x, y: token.y };
      this.live.set(verdict.tokenId, { from, alias: moved.id, tokenId: verdict.tokenId, start, way: null, followers: new Map(), lastAt: 0 });
      this.step.begin(this.heldIds());
      this.armIdle();
    }
    const current = this.live.get(verdict.tokenId);
    if (current === undefined) return;
    current.lastAt = this.ports.now();
    current.way = movedOn(context, state, token, current.way, moved);
    const { at } = current.way;
    const along = this.along(context, state, current, wayPath(current.way.way), group);
    this.step.write((draft) => {
      const tokens = sceneTokens(draft.objects);
      putAll(tokens, [{ id: verdict.tokenId, at }, ...along]);
    });
  }

  /** The tokens that come along with a drag, where its way has them now; one that joins is held from where it stands. */
  private along(context: MoveContext, state: MoveState, live: LiveDrag, path: readonly Point[], group: ReadonlySet<string>): Follower[] {
    const token = mapTokens(state.objects)[live.tokenId];
    if (token === undefined) return [];
    const along = cameAlong(context, state, token, path, new Set([...group, ...this.live.keys()]), live.followers);
    const joined = along.filter(({ id }) => !live.followers.has(id));
    for (const { id, start } of joined) live.followers.set(id, start);
    if (joined.length > 0) this.step.hold(this.heldIds());
    return along;
  }

  /**
   * The player's drop of a token: where it ended their drag (where the GM's own drop would put it
   * coming from the drop's place, or from before the first wall on the way there), false
   * when it was refused (the token went back, or the GM had taken the drag over), or why it
   * was where the player is told, and null when no drag of theirs was under way.
   */
  drop(from: string, scene: string, move: MovedToken): Dropped | null {
    const state = this.store.getState();
    const live = this.find(from, move.id);
    const context = this.context(state, from, live);
    const tokenId = context.scene === scene ? context.listedToken(move.id) : undefined;
    if (tokenId !== undefined && this.taken.delete(key(from, tokenId))) return false;
    if (live === undefined) return null;
    const verdict = checkMove(from, { scene, ...move }, context);
    if (!verdict.ok || this.gmHolds(state)) {
      this.end([live], 'back');
      return refusalReason(verdict) ?? false;
    }
    const token = mapTokens(state.objects)[live.tokenId];
    const ending = token === undefined ? null : putDown(context, state, token, movedOn(context, state, token, live.way, move));
    this.end([live], ending ?? 'back');
    return ending?.at ?? false;
  }

  /**
   * The player let go without a drop (a second finger took the map, a cancelled touch, a drop where
   * the drag began): the tokens go back where the drag took them from, and no undo step is left.
   */
  cancel(from: string, cancel: PlayerDragCancel): void {
    for (const id of [cancel.id, ...(cancel.with ?? [])]) {
      const live = this.find(from, id);
      const context = this.context(this.store.getState(), from, live);
      if (context.scene !== cancel.scene) return;
      const tokenId = context.listedToken(id);
      if (tokenId !== undefined) this.taken.delete(key(from, tokenId));
      if (live !== undefined) this.end([live], 'back');
    }
  }

  /** A player left the table: their drags end with the tokens where they are. */
  playerLeft(player: string): void {
    this.endWhereTheyAre([...this.live.values()].filter((live) => live.from === player));
  }

  /** Ends every drag with its token where it is: the shared scene changed or sharing stops. */
  stop(): void {
    this.end([...this.live.values()], 'as-is');
    this.taken.clear();
  }

  /** Hears the store: the GM holding tokens takes the drags over, and a scene that unloads ends them. */
  storeChanged(state: MoveState): void {
    if (this.step.writing || this.live.size === 0) return;
    if (!playable(state)) return this.end([...this.live.values()], 'as-is');
    if (!this.gmHolds(state)) return;
    for (const live of this.live.values()) if (Object.hasOwn(state.heldTokens, live.tokenId)) this.taken.add(key(live.from, live.tokenId));
    // No write here: the hold is the GM's now, and the GM's own drag opens its transaction next.
    this.end([...this.live.values()], 'as-is');
  }

  /**
   * Ends drags: puts each token down at a place (on top, as a drop), back where it was taken from, or
   * leaves it as it is, and those that came along behind it with it; the last drag to end lets go of
   * the hold and closes the transaction, as one undo step when a token moved for good.
   */
  private end(drags: readonly LiveDrag[], outcome: Ending | 'back' | 'as-is'): void {
    if (drags.length === 0) return;
    const others = new Set(this.live.keys());
    for (const live of drags) this.live.delete(live.tokenId);
    const last = this.live.size === 0;
    if (outcome !== 'back') this.step.moved();
    if (outcome !== 'as-is') {
      const endings = outcome === 'back' ? [] : drags.flatMap((live) => this.endings(live, outcome, others));
      this.step.write((draft) => {
        const tokens = sceneTokens(draft.objects);
        if (outcome === 'back') putAll(tokens, drags.flatMap(({ tokenId, start, followers }) => [{ id: tokenId, at: start }, ...[...followers].map(([id, at]) => ({ id, at }))]));
        if (endings.length > 0) placeTokens(draft, endings.map(({ id, at }) => ({ id, ...at })));
        // What each moved counts in the drop's own write, so undo gives it back
        for (const { id, distance } of endings) if (distance !== null) countTurnMoveIn(draft, [id], distance);
        if (last && Object.keys(draft.heldTokens).length > 0) draft.heldTokens = {};
      });
    }
    if (!last) return outcome === 'as-is' ? undefined : this.step.hold(this.heldIds());
    this.cancelIdle();
    this.step.end();
  }

  /** Where a dropped token and those behind it are put down, and how far each moved in the turn; followers first, so the one dropped lies on top. */
  private endings(live: LiveDrag, { at, path }: Ending, moved: ReadonlySet<string>): { readonly id: string; readonly at: Point; readonly distance: number | null }[] {
    const state = this.store.getState();
    const context = this.context(state, live.from, live);
    const token = mapTokens(state.objects)[live.tokenId];
    const along = token === undefined ? [] : cameAlong(context, state, token, path, moved, live.followers);
    const behind = along.map((follower) => settled(context, state, follower));
    return [...behind.reverse(), { id: live.tokenId, at, distance: context.turnMove?.(live.tokenId, path) ?? null }];
  }

  /** Drops each drag's token where it is, as a drop puts it down there, or puts it back when its player may no longer move it. */
  private endWhereTheyAre(drags: readonly LiveDrag[]): void {
    for (const live of drags) {
      const state = this.store.getState();
      const token = mapTokens(state.objects)[live.tokenId];
      const context = this.context(state, live.from, live);
      const verdict = token === undefined || context.scene === null ? null : checkMove(live.from, { scene: context.scene, id: live.alias, x: token.x, y: token.y }, context);
      const ending = verdict?.ok === true && token !== undefined ? putDown(context, state, token, movedOn(context, state, token, live.way, token)) : null;
      this.end([live], ending ?? 'back');
    }
  }

  /** The tokens under a drag and those that come along behind one. */
  private heldIds(): string[] {
    return [...this.live.values()].flatMap(({ tokenId, followers }) => [tokenId, ...followers.keys()]);
  }

  /** The player's drag of the token they know by `alias`. */
  private find(from: string, alias: string): LiveDrag | undefined {
    for (const live of this.live.values()) if (live.from === from && live.alias === alias) return live;
    return undefined;
  }

  /** What a drag message is checked against: a drag under way keeps its token even should it leave the players' list meanwhile. */
  private context(state: MoveState, from: string, live: LiveDrag | undefined): MoveContext {
    const context = this.ports.context(state, from);
    return live === undefined ? context : { ...context, listedToken: (alias) => (alias === live.alias ? live.tokenId : context.listedToken(alias)) };
  }

  private armIdle(): void {
    if (this.idle !== undefined) return;
    this.idle = this.ports.setTimer(() => {
      this.idle = undefined;
      const now = this.ports.now();
      this.endWhereTheyAre([...this.live.values()].filter((live) => now - live.lastAt >= DRAG_IDLE_MS));
      if (this.live.size > 0) this.armIdle();
    }, DRAG_IDLE_MS / 3);
  }

  private cancelIdle(): void {
    if (this.idle !== undefined) this.ports.clearTimer(this.idle);
    this.idle = undefined;
  }
}
