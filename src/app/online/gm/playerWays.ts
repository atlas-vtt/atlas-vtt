import { snapTokenCenter } from '../../grid/gridPlacement';
import { cellCentreAt } from '../../measure/measureGrid';
import { followersOf, placesInQueue } from '../../tokens/followers';
import { resolveLevel } from '../../levels/sceneLevels';
import { hiddenFromPlayers } from '../../perception/framePerception';
import type { TokenEntity } from '../../types';
import { follow, putDownWay, reaches, stopAtWalls, through, trailBehind, wayFrom, wayPath, type Point, type WayLimit, type WayRules, type WayStep } from '../movement/index.ts';
import type { MovedToken } from '../protocol/index.ts';
import { dropPlace, wallsOf, type DropState, type MoveContext } from './moveCheck.ts';
import { snapGridOf } from './scenePicture.ts';

/** A cell for a scene that names none. */
const DEFAULT_CELL = 70;

/** What a player's way of a token is worked out by, as their page works it out: the walls it stops at, and the grid it snaps to. */
export function wayRules(context: Pick<MoveContext, 'walls' | 'map'>, state: DropState, token: Pick<TokenEntity, 'id' | 'size'>): WayRules {
  const walls = wallsOf(context, state, token.id);
  const grid = snapGridOf(state.grid ?? null);
  const cell = grid?.size ?? state.grid?.size ?? 0;
  return {
    reaches: (from, to) => walls === null || reaches(walls, from, to),
    land: (from, to) => (walls === null ? to : stopAtWalls(walls, from, to)),
    snap: (point) => (grid === null ? point : snapTokenCenter(point, token.size || 1, grid.type, grid.size, (at) => cellCentreAt(grid, at))),
    // A cell of no size would divide a way into endlessly many parts
    cell: cell > 0 ? cell : DEFAULT_CELL,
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

/**
 * Whether the turn's movement is what keeps a token from the place its player asks for: the way
 * there, up to a wall, costs more than is left.
 */
export function fallsShort(context: MoveContext, state: DropState, token: TokenEntity, step: WayStep | null, moved: Pick<MovedToken, 'x' | 'y' | 'via'>): boolean {
  const limit = wayLimit(context, token.id);
  if (limit === null) return false;
  const { way } = movedOn({ ...context, moveLeft: () => null }, state, token, step, moved);
  return limit.cost(wayPath(way)) > limit.left + 1e-6;
}

/** Where a token is put down, and the way it took there. */
export interface PutDown {
  readonly at: Point;
  readonly path: readonly Point[];
}

/** Where a token whose way brought it to `step` is put down; null where it reaches no place to stand on, or none it may still go to. */
export function putDown(context: MoveContext, state: DropState, token: TokenEntity, step: WayStep): PutDown | null {
  const at = dropPlace(context, state, { ...token, ...step.at }, step.at);
  const path = at === null ? null : putDownWay(step.way, at, wayRules(context, state, token), wayLimit(context, token.id));
  return at === null || path === null ? null : { at, path };
}

/** A token that comes along behind another: where it stood, where it is now, and the way it took. */
export interface Follower {
  readonly id: string;
  readonly start: Point;
  readonly at: Point;
  readonly path: readonly Point[];
}

/**
 * Which tokens stay where they are though the one they follow is moved: one held by a drag of its
 * own (`held`) or out of its turn, one on another level, one the mover may not know, and a seen one
 * behind a hidden leader, whose place it would give away.
 */
function stays(context: MoveContext, state: DropState, leader: TokenEntity, held: ReadonlySet<string>): (token: TokenEntity) => boolean {
  const level = resolveLevel(state.levels, leader.level);
  return (token) => held.has(token.id) || context.outOfTurn?.(token.id) === true || resolveLevel(state.levels, token.level) !== level
    || (hiddenFromPlayers(token) ? context.gm !== true : hiddenFromPlayers(leader));
}

/**
 * The one rule by which tokens follow (`BaseToken.follows`), whoever moves the leader: a player's
 * drag or step, a finger on the player window, the GM's drag. They come along behind `leader` on its
 * way `path`, each where it gets to: it stops at walls and where its own movement of the turn ends,
 * and catches up with a leader far ahead by twice the leader's way at most. A leader that has not
 * moved moves nobody, and one that stays (`stays`) keeps those behind it.
 * `before` are those that came along with this move so far: each is told from where it stood before
 * the move, and one that comes no longer goes back there.
 */
export function cameAlong(context: MoveContext, state: DropState, leader: TokenEntity, path: readonly Point[], held: ReadonlySet<string>, before: ReadonlyMap<string, Follower> = new Map()): Follower[] {
  const queue = followersOf(context.tokens, leader.id, stays(context, state, leader, held));
  const places = placesInQueue(leader, queue);
  const length = path.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - path[index]!.x, point.y - path[index]!.y), 0);
  const walks = new Set(length < 0.5 ? [] : [leader.id]);
  const came = queue.flatMap((token, index): Follower[] => {
    if (token.follows === undefined || !walks.has(token.follows)) return [];
    const rules = wayRules(context, state, token);
    const start = before.get(token.id)?.start ?? { x: token.x, y: token.y };
    const trailed = trailBehind(start, path, places[index]! * rules.cell, rules, wayLimit(context, token.id), length * 2 + rules.cell);
    if (trailed === null) return [];
    walks.add(token.id);
    return [{ id: token.id, start, ...trailed }];
  });
  const back = [...before.values()].filter(({ id }) => !came.some((follower) => follower.id === id));
  return [...came, ...back.map(({ id, start }) => ({ id, start, at: start, path: [start] }))];
}

/** The way of a token that came along behind another until now, as that of a drag of its own. */
export function ownWay({ at, path }: Follower, { snap }: WayRules): WayStep {
  return { way: { corners: path.slice(0, -1).map(snap), landing: snap(at) }, at };
}

/** A token put down: where, the way it took, and how far that moved it in the turn, where that is counted. */
export interface Settled extends PutDown {
  readonly id: string;
  readonly distance: number | null;
}

/** Where a token that came along is put down, on a place to stand on; back where it stood where it reaches none. */
export function settled(context: MoveContext, state: DropState, { id, start, at, path }: Follower): Settled {
  const token = context.tokens[id];
  const down = token === undefined || path.length < 2 ? null : dropPlace(context, state, { ...token, ...at }, at);
  const limit = wayLimit(context, id);
  if (token === undefined || down === null) return { id, at: start, path: [start], distance: null };
  const way = [...path.slice(0, -1).map(wayRules(context, state, token).snap), down];
  if (limit !== null && limit.cost(way) > limit.left + 1e-6) return { id, at: start, path: [start], distance: null };
  return { id, at: down, path: way, distance: context.turnMove?.(id, way) ?? null };
}
