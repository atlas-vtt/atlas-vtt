import type { MarkPoint } from './marks.ts';
import { isRecord } from './shape.ts';
import { MAX_COORDINATE, TOKEN_ID_PATTERN } from './tokens.ts';

/** The longest scene id a message carries. */
export const MAX_SCENE_ID = 64;

/** The grid players' tokens snap to on a drop, as Atlas's own drop snaps them. */
export interface SnapGrid {
  readonly type: 'square' | 'hex-horizontal' | 'hex-vertical';
  /** Cell size in world pixels: a square's side, a hex's flat-to-flat distance. */
  readonly size: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** Why the GM refused a move, where it says: out of its turn, play paused, or farther than the token may still go this turn. */
export type MoveRefusedReason = 'turn' | 'paused' | 'limit';

/** The first GM level that takes corners, groups and followers in players' moves; an older one reads the one token and its place. */
export const WAY_GM_LEVEL = 20;
/** The most corners the way of one token names, and the most tokens that go along with the one a player drags. */
export const MAX_VIA = 40;
export const MAX_GROUP = 24;
/** The most corners all tokens of a move name together: a full group with this many, each to a hundredth of a pixel (`roundMove`), still fits a player's frame (`MAX_PLAYER_FRAME`). */
export const MAX_GROUP_VIA = 96;

/** A token of a player's move: its centre in world pixels, and the corners of its way that the player set (waypoints), in order. */
export interface MovedToken {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly via?: readonly MarkPoint[];
}

/** A player puts one of their tokens down, and those of theirs that were moved with it (`with`), each checked by itself. */
export interface PlayerMove extends MovedToken {
  readonly t: 'move';
  readonly scene: string;
  readonly with?: readonly MovedToken[];
}

/**
 * A player is dragging one of their tokens, and those moved with it (`with`): each centre now, in
 * world pixels, not snapped. Sent while the drag lasts (the latest wins); the drop follows as a `move`.
 */
export interface PlayerDrag extends MovedToken {
  readonly t: 'drag';
  readonly scene: string;
  readonly with?: readonly MovedToken[];
}

/**
 * A player lets go of a drag without putting the token down (a second finger took the map, the touch
 * was cancelled, or the drop lay where the drag began): the GM puts the token, and those dragged
 * with it, back where the drag took them from, leaving no undo step.
 */
export interface PlayerDragCancel {
  readonly t: 'drag-cancel';
  readonly scene: string;
  readonly id: string;
  readonly with?: readonly string[];
}

/**
 * A player has one of their tokens follow another they see (`leader`), or no longer (null): it then
 * comes along behind whenever that one moves. A GM below `WAY_GM_LEVEL` leaves it unread.
 */
export interface PlayerFollow {
  readonly t: 'follow';
  readonly scene: string;
  readonly id: string;
  readonly leader: string | null;
}

/**
 * The GM did not take a player's move: the token stays where the GM has it, which is `x`, `y`
 * when the players see it, else the place in the last list.
 */
export interface MoveRefused {
  readonly t: 'move-refused';
  readonly scene: string;
  readonly id: string;
  readonly x: number | null;
  readonly y: number | null;
  /**
   * Why, where it was the turn (the token may move only on its turn), a pause (the GM paused play:
   * `TableModeMessage`) or the turn's movement, which is used up. Other refusals give none. Absent from older GMs; `paused` and `limit` added later.
   */
  readonly reason?: MoveRefusedReason;
}

/** The first GM level that takes a player's turn of a token (`PlayerTurn`). */
export const TURN_GM_LEVEL = 19;

/**
 * A player turns one of their tokens to look another way: `rotation` as a token's own
 * (`SharedToken.rotation`: degrees, 0 the art upright, clockwise). The token stays where it stands.
 * A GM below `TURN_GM_LEVEL` leaves it unread.
 */
export interface PlayerTurn {
  readonly t: 'turn';
  readonly scene: string;
  readonly id: string;
  readonly rotation: number;
}

/**
 * The GM did not take a player's turn of a token: it looks as the GM has it, which is the
 * `rotation` of the token list. `reason` as a refused move's (`MoveRefused.reason`): a token that
 * may not move may not turn.
 */
export interface TurnRefused {
  readonly t: 'turn-refused';
  readonly scene: string;
  readonly id: string;
  readonly reason?: MoveRefusedReason;
}

const GRID_TYPES: readonly string[] = ['square', 'hex-horizontal', 'hex-vertical'];
const isCoordinate = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE;
const isSceneId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_SCENE_ID;
const isTokenId = (value: unknown): value is string => typeof value === 'string' && TOKEN_ID_PATTERN.test(value);

/** A snap grid, null for none, or undefined for anything malformed. */
export function parseSnapGrid(value: unknown): SnapGrid | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || typeof value.type !== 'string' || !GRID_TYPES.includes(value.type)) return undefined;
  const { size, offsetX, offsetY } = value;
  if (!isCoordinate(size) || !(size > 0) || !isCoordinate(offsetX) || !isCoordinate(offsetY)) return undefined;
  return { type: value.type as SnapGrid['type'], size, offsetX, offsetY };
}

/** The corners of a move, or undefined for none and for any that cannot be read: the move then goes straight. */
function parseVia(value: unknown): MarkPoint[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_VIA) return undefined;
  const via = value.flatMap((point: unknown): MarkPoint[] => {
    if (!Array.isArray(point) || point.length !== 2) return [];
    const [x, y] = point as unknown[];
    return isCoordinate(x) && isCoordinate(y) ? [[x, y]] : [];
  });
  return via.length === value.length ? via : undefined;
}

function parseMoved(value: unknown): MovedToken | null {
  if (!isRecord(value)) return null;
  const { id, x, y } = value;
  if (!isTokenId(id) || !isCoordinate(x) || !isCoordinate(y)) return null;
  const via = parseVia(value.via);
  return { id, x, y, ...(via !== undefined && { via }) };
}

/** The tokens that go along with one, each once and never it itself, or undefined for none and for any that cannot be read. */
function parseGroup(value: unknown, id: string): MovedToken[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_GROUP) return undefined;
  const group = value.flatMap((entry: unknown) => parseMoved(entry) ?? []);
  return group.length === value.length && new Set([id, ...group.map((moved) => moved.id)]).size === group.length + 1 ? group : undefined;
}

/** A place of a move as it is sent: to a hundredth of a pixel, finer than any screen shows, so that a full message fits its frame. */
export const roundMove = (value: number): number => Math.round(value * 100) / 100;

/** A player's move or drag as the GM reads it, or null for anything malformed and for one that names more corners than a page sends. */
export function parsePlayerMove<T extends 'move' | 'drag'>(value: Record<string, unknown>, t: T): (MovedToken & { readonly t: T; readonly scene: string; readonly with?: readonly MovedToken[] }) | null {
  const moved = parseMoved(value);
  if (!isSceneId(value.scene) || moved === null) return null;
  const group = parseGroup(value.with, moved.id);
  if ([moved, ...(group ?? [])].reduce((sum, { via }) => sum + (via?.length ?? 0), 0) > MAX_GROUP_VIA) return null;
  return { t, scene: value.scene, ...moved, ...(group !== undefined && { with: group }) };
}

/** A drag cancel as the GM reads it, or null for anything malformed. */
export function parseDragCancel(value: Record<string, unknown>): PlayerDragCancel | null {
  const { scene, id } = value;
  if (!isSceneId(scene) || !isTokenId(id)) return null;
  const group = Array.isArray(value.with) && value.with.length <= MAX_GROUP ? value.with.filter(isTokenId) : [];
  return { t: 'drag-cancel', scene, id, ...(group.length > 0 && { with: group }) };
}

/** A player's word that a token follows another as the GM reads it, or null for anything malformed. */
export function parsePlayerFollow(value: Record<string, unknown>): PlayerFollow | null {
  const { scene, id, leader } = value;
  return isSceneId(scene) && isTokenId(id) && (leader === null || isTokenId(leader)) && leader !== id ? { t: 'follow', scene, id, leader } : null;
}

/** A player's turn of a token as the GM reads it, or null for anything malformed. */
export function parsePlayerTurn(value: Record<string, unknown>): PlayerTurn | null {
  const { scene, id, rotation } = value;
  return isSceneId(scene) && isTokenId(id) && typeof rotation === 'number' && rotation >= 0 && rotation <= 360 ? { t: 'turn', scene, id, rotation } : null;
}

/** The reason is optional: anything a page does not know reads as none, so it never fails on it. */
function refusedReason(value: unknown): { readonly reason?: MoveRefusedReason } {
  return value === 'turn' || value === 'paused' || value === 'limit' ? { reason: value } : {};
}

/** A refused turn as the client reads it, or null for anything malformed. */
export function parseTurnRefused(value: Record<string, unknown>): TurnRefused | null {
  const { scene, id } = value;
  return isSceneId(scene) && isTokenId(id) ? { t: 'turn-refused', scene, id, ...refusedReason(value.reason) } : null;
}

/** A refused move as the client reads it, or null for anything malformed. */
export function parseMoveRefused(value: Record<string, unknown>): MoveRefused | null {
  const { scene, id, x, y } = value;
  if (!isSceneId(scene) || !isTokenId(id)) return null;
  const reason = refusedReason(value.reason);
  if (x === null && y === null) return { t: 'move-refused', scene, id, x: null, y: null, ...reason };
  return isCoordinate(x) && isCoordinate(y) ? { t: 'move-refused', scene, id, x, y, ...reason } : null;
}
