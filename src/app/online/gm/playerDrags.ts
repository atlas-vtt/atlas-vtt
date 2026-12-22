import type { MovedToken, MoveRefusedReason, PlayerDrag, PlayerDragCancel } from '../protocol/index.ts';
import { wayPath, type Point } from '../movement/index.ts';
import { DragStep } from './dragStep.ts';
import { landingOf, writeLandings, type Landing } from './landings.ts';
import { LiveDrags, type LiveDrag } from './liveDrags.ts';
import { checkMove, MoveRate, refusalReason, samePlace, type MoveContext } from './moveCheck.ts';
import type { MoveState, MoveStore } from './playerMoves.ts';
import { cameAlong, fallsShort, movedOn, putDown, wayRules, type PutDown } from './playerWays.ts';
import { sceneTokens } from '../../tokens/offMap';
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

/** A drag that ends, and where its token is put down; null puts it back where it was taken from. */
type Ending = readonly [LiveDrag, PutDown | null];

/** What became of a token whose player let go of it: where it is put down, or null where the drop was refused, and why it is not where they put it, where they are told. */
export interface Dropped {
  readonly at: Point | null;
  readonly reason?: MoveRefusedReason | undefined;
}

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
  private readonly live = new LiveDrags();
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

  /** The way of each token under a drag, by GM token id (`LiveDrags.ways`). */
  ways(): Map<string, readonly Point[]> {
    return this.live.ways();
  }

  /** The player whose drag holds a token or brings it along (by GM token id), or undefined while none does. */
  draggerOf(tokenId: string): string | undefined {
    return this.live.of(tokenId)?.from;
  }

  /** The tokens players' drags hold or bring along, by GM id. */
  tokenIds(): string[] {
    return this.live.tokenIds();
  }

  /** A drag message: starts or moves the player's drag of each token it names, all in one write, or ends it where the token may no longer be theirs. */
  receive(from: string, drag: PlayerDrag): void {
    const before = this.store.getState();
    if (!this.rate.take(from, this.ports.now()) || !playable(before) || this.gmHolds(before)) return;
    const checked = [drag, ...(drag.with ?? [])].map((move) => ({ move, verdict: checkMove(from, { scene: drag.scene, ...move }, this.context(before, from)) }));
    this.end(checked.flatMap(({ move, verdict }): Ending[] => {
      const live = verdict.ok || verdict.reason === 'place' ? undefined : this.live.find(from, move.id);
      return live === undefined ? [] : [[live, null]];
    }));
    const state = this.store.getState();
    const context = this.context(state, from);
    const moved = checked.flatMap(({ move, verdict }) => {
      const token = verdict.ok ? context.tokens[verdict.tokenId] : undefined;
      if (token === undefined || this.taken.has(key(from, token.id))) return [];
      const live = this.live.find(from, move.id) ?? this.live.take(from, move.id, token, context, state, this.ports.now());
      if (live === null) return [];
      live.lastAt = this.ports.now();
      live.way = movedOn(context, state, token, live.way, move);
      return [{ live, token, step: live.way }];
    });
    if (moved.length === 0) return;
    const held = this.byThemselves(context, checked.map(({ move }) => move));
    const places = moved.flatMap(({ live, token, step }) => {
      const along = cameAlong(context, state, token, wayPath(step.way), held, live.followers);
      live.followers = new Map(along.flatMap((follower) => (follower.path.length > 1 ? [[follower.id, follower]] : [])));
      return [{ id: token.id, at: step.at }, ...along];
    });
    this.step.begin(this.live.tokenIds());
    this.armIdle();
    this.step.write((draft) => putAll(sceneTokens(draft.objects), places));
  }

  /**
   * The player's drop of tokens: each ends where the GM's own drop would put it coming from the
   * drop's place, or from before the first wall on the way there. Tells what became of each by the
   * id the player knows; none for those no drag held or brought along.
   */
  drop(from: string, scene: string, moves: readonly MovedToken[]): Map<string, Dropped> {
    const state = this.store.getState();
    const context = this.context(state, from);
    const dropped = new Map<string, Dropped>();
    const held = this.byThemselves(context, moves);
    const endings = moves.flatMap((move): Ending[] => {
      const tokenId = context.scene === scene ? context.listedToken(move.id) : undefined;
      if (tokenId !== undefined && this.taken.delete(key(from, tokenId))) {
        dropped.set(move.id, { at: null });
        return [];
      }
      const verdict = checkMove(from, { scene, ...move }, context);
      const token = verdict.ok ? context.tokens[verdict.tokenId] : undefined;
      const dragged = token !== undefined && this.live.of(token.id) !== undefined;
      const live = this.live.find(from, move.id) ?? (dragged ? this.live.take(from, move.id, token, context, state, this.ports.now()) : undefined);
      if (live === undefined) return [];
      if (live === null) {
        // Another player's drag holds it
        dropped.set(move.id, { at: null });
        return [];
      }
      if (token === undefined || this.gmHolds(state)) {
        dropped.set(move.id, { at: null, reason: refusalReason(verdict) });
        return [[live, null]];
      }
      const down = putDown(context, state, token, movedOn(context, state, token, live.way, move));
      const short = fallsShort(context, state, token, live.way, move);
      dropped.set(move.id, { at: down?.at ?? null, ...(short && { reason: 'limit' }) });
      // Kept where it was taken from: it goes back, as after a drop refused
      const kept = down !== null && samePlace(down.at, live.start) && (short || !samePlace(down.at, wayRules(context, state, token).snap(move)));
      return [[live, kept ? null : down]];
    });
    this.end(endings, held);
    return dropped;
  }

  /**
   * The player let go without a drop (a second finger took the map, a cancelled touch, a drop where
   * the drag began): the tokens go back where the drag took them from, and no undo step is left.
   */
  cancel(from: string, cancel: PlayerDragCancel): void {
    const context = this.context(this.store.getState(), from);
    if (context.scene !== cancel.scene) return;
    const ids = [cancel.id, ...(cancel.with ?? [])];
    for (const tokenId of ids.flatMap((id) => context.listedToken(id) ?? [])) this.taken.delete(key(from, tokenId));
    this.end(ids.flatMap((id): Ending[] => {
      const live = this.live.find(from, id);
      return live === undefined ? [] : [[live, null]];
    }));
  }

  /** Takes a message whose drops and other moves are one undo step (`DragStep.together`). */
  together(take: () => void): void {
    this.step.together(take);
  }

  /** Puts down tokens no drag holds, for good though a drag under way be called off. */
  land(landings: readonly Landing[]): void {
    this.step.moved();
    this.step.write((draft) => writeLandings(draft, landings));
  }

  /** Players left the table: their drags end with the tokens where they are, all at once, so none comes along behind another put down before it. */
  playerLeft(...players: readonly string[]): void {
    this.endWhereTheyAre(this.live.all().filter((live) => players.includes(live.from)));
  }

  /** Ends every drag with its token where it is: the shared scene changed or sharing stops. */
  stop(): void {
    this.leave();
    this.taken.clear();
  }

  /** Hears the store: the GM holding tokens takes the drags over, and a scene that unloads ends them. */
  storeChanged(state: MoveState): void {
    if (this.step.writing || this.live.size === 0) return;
    if (!playable(state)) return this.leave();
    if (!this.gmHolds(state)) return;
    for (const live of this.live.all()) if (Object.hasOwn(state.heldTokens, live.tokenId)) this.taken.add(key(live.from, live.tokenId));
    // No write here: the hold is the GM's now, and the GM's own drag opens its transaction next.
    this.leave();
  }

  /** Every drag ends with its tokens where they are, as they lie. */
  private leave(): void {
    if (this.live.size === 0) return;
    this.live.clear();
    this.step.moved();
    this.close();
  }

  /**
   * Ends drags in one write: each token is put down at its place, on top as a drop puts it, with
   * those that came along behind it (`landingOf`), or all of them go back where they were taken from.
   * The last drag to end lets go of the hold and closes the transaction, as one undo step when a
   * token moved for good. `held` are tokens that move by themselves in the same drop.
   */
  private end(endings: readonly Ending[], held: ReadonlySet<string> = new Set()): void {
    if (endings.length === 0) return;
    const state = this.store.getState();
    const alone = new Set([...held, ...this.live.held()]);
    const landings = endings.flatMap(([live, down]) => {
      const context = this.context(state, live.from);
      const token = context.tokens[live.tokenId];
      return down === null || token === undefined ? [] : [landingOf(context, state, token, down, alone, live.followers)];
    });
    const back = endings.flatMap(([{ tokenId, start, followers }, down]) => (down !== null ? [] : [{ id: tokenId, at: start }, ...[...followers.values()].map((follower) => ({ id: follower.id, at: follower.start }))]));
    for (const [live] of endings) this.live.delete(live);
    const last = this.live.size === 0;
    if (landings.length > 0) this.step.moved();
    this.step.write((draft) => {
      putAll(sceneTokens(draft.objects), back);
      writeLandings(draft, landings);
      if (last && Object.keys(draft.heldTokens).length > 0) draft.heldTokens = {};
    });
    if (last) this.close();
    else this.step.hold(this.live.tokenIds());
  }

  private close(): void {
    this.cancelIdle();
    this.step.end();
  }

  /** Drops each drag's token where it is, as a drop puts it down there, or puts it back when its player may no longer move it. */
  private endWhereTheyAre(drags: readonly LiveDrag[]): void {
    const state = this.store.getState();
    this.end(drags.map((live): Ending => {
      const context = this.context(state, live.from);
      const token = context.tokens[live.tokenId];
      const verdict = token === undefined || context.scene === null ? null : checkMove(live.from, { scene: context.scene, id: live.alias, x: token.x, y: token.y }, context);
      return [live, verdict?.ok === true && token !== undefined ? putDown(context, state, token, movedOn(context, state, token, live.way, token)) : null];
    }));
  }

  /** The tokens that move by themselves while a message names `moves`: those, and all a drag holds. */
  private byThemselves(context: MoveContext, moves: readonly MovedToken[]): Set<string> {
    return new Set([...moves.flatMap(({ id }) => context.listedToken(id) ?? []), ...this.live.held()]);
  }

  /** What a player's message is checked against: a drag under way keeps its token even should it leave the players' list meanwhile. */
  private context(state: MoveState, from: string): MoveContext {
    const context = this.ports.context(state, from);
    return { ...context, listedToken: (alias) => this.live.find(from, alias)?.tokenId ?? context.listedToken(alias) };
  }

  private armIdle(): void {
    if (this.idle !== undefined) return;
    this.idle = this.ports.setTimer(() => {
      this.idle = undefined;
      const now = this.ports.now();
      this.endWhereTheyAre(this.live.all().filter((live) => now - live.lastAt >= DRAG_IDLE_MS));
      if (this.live.size > 0) this.armIdle();
    }, DRAG_IDLE_MS / 3);
  }

  private cancelIdle(): void {
    if (this.idle !== undefined) this.ports.clearTimer(this.idle);
    this.idle = undefined;
  }
}
