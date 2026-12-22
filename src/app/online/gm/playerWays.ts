import { snapTokenCenter } from '../../grid/gridPlacement';
import { cellCentreAt } from '../../measure/measureGrid';
import { followersOf, placesInQueue } from '../../tokens/followers';
import type { TokenEntity } from '../../types';
import { follow, reaches, stopAtWalls, through, trailBehind, wayFrom, wayPath, wayTo, type Point, type WayLimit, type WayRules, type WayStep } from '../movement/index.ts';
import type { MovedToken } from '../protocol/index.ts';
import { dropPlace, wallsOf, type DropState, type MoveContext } from './moveCheck.ts';
import { snapGridOf } from './scenePicture.ts';

/** A cell for a scene that names none. */
const DEFAULT_CELL = 70;

/** What a player's way of a token is worked out by, as their page works it out: the walls it stops at, and the grid it snaps to. */
export function wayRules(context: Pick<MoveContext, 'walls' | 'map'>, state: DropState, token: Pick<TokenEntity, 'id' | 'size'>): WayRules {
  const walls = wallsOf(context, state, token.id);
  const grid = snapGridOf(state.grid ?? null);
  return {
    reaches: (from, to) => walls === null || reaches(walls, from, to),
    land: (from, to) => (walls === null ? to : stopAtWalls(walls, from, to)),
    snap: (point) => (grid === null ? point : snapTokenCenter(point, token.size || 1, grid.type, grid.size, (at) => cellCentreAt(grid, at))),
    cell: grid?.size ?? state.grid?.size ?? DEFAULT_CELL,
  };
}

/** How far a token may still go in the turn and what a way costs it, or null where nothing limits it. */
export function wayLimit(context: MoveContext, tokenId: string): WayLimit | null {
  const left = context.moveLeft?.(tokenId) ?? null;
  return left === null ? null : { left, cost: (path) => context.wayCost?.(tokenId, path) ?? 0 };
}

/** A token on its way as a player's message moves it on: through the corners they set, to the place they name, up to a wall and as far as it may still go. */
export function movedOn(context: MoveContext, state: DropState, token: TokenEntity, step: WayStep | null, moved: Pick<MovedToken, 'x' | 'y' | 'via'>): WayStep {
  const rules = wayRules(context, state, token);
  const limit = wayLimit(context, token.id);
  // From where the store has it: the last message left it there.
  const from = step === null ? wayFrom(token, rules) : { ...step, at: { x: token.x, y: token.y } };
  const via = (moved.via ?? []).map(([x, y]) => ({ x, y }));
  return follow(through(from, via, rules, limit), { x: moved.x, y: moved.y }, rules, limit);
}

/** Where a token whose way brought it to `step` is put down, and the way it took there; null where it reaches no place to stand on. */
export function putDown(context: MoveContext, state: DropState, token: TokenEntity, step: WayStep): { readonly at: Point; readonly path: readonly Point[] } | null {
  const at = dropPlace(context, state, { ...token, ...step.at }, step.at);
  return at === null ? null : { at, path: wayPath(wayTo(step.way, at, wayRules(context, state, token))) };
}

/** A token that came along behind another: where it stood, where it is now, and the way it took. */
export interface Follower {
  readonly id: string;
  readonly start: Point;
  readonly at: Point;
  readonly path: readonly Point[];
}

/**
 * The tokens that come along behind `leader`, which went along `path`, each where it gets to: a
 * token waits where it may not move now (out of its turn), stops at walls and where its own movement
 * of the turn ends, and catches up with a leader far ahead by twice the leader's way at most.
 * `starts` are where they stood as the leader's move began, where they have moved since.
 */
export function cameAlong(context: MoveContext, state: DropState, leader: TokenEntity, path: readonly Point[], moved: ReadonlySet<string>, starts: ReadonlyMap<string, Point> = new Map()): Follower[] {
  const queue = followersOf(context.tokens, leader.id, moved);
  if (queue.length === 0) return [];
  const places = placesInQueue(leader, queue);
  const length = path.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - path[index]!.x, point.y - path[index]!.y), 0);
  return queue.flatMap((token, index): Follower[] => {
    if (context.outOfTurn?.(token.id) === true) return [];
    const rules = wayRules(context, state, token);
    const start = starts.get(token.id) ?? { x: token.x, y: token.y };
    const trailed = trailBehind(start, path, places[index]! * rules.cell, rules, wayLimit(context, token.id), length * 2 + rules.cell);
    return [{ id: token.id, start, at: trailed?.at ?? start, path: trailed?.path ?? [start] }];
  });
}

/** Where a token that came along is put down, on a place to stand on, and how far it moved in the turn; back where it stood where it reaches none. */
export function settled(context: MoveContext, state: DropState, { id, start, at, path }: Follower): { readonly id: string; readonly at: Point; readonly distance: number | null } {
  const token = context.tokens[id];
  const down = token === undefined || path.length < 2 ? null : dropPlace(context, state, { ...token, ...at }, at);
  if (token === undefined || down === null) return { id, at: start, distance: null };
  const { snap } = wayRules(context, state, token);
  return { id, at: down, distance: context.turnMove?.(id, [...path.slice(0, -1).map(snap), down]) ?? null };
}
