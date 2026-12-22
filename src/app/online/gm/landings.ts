import { placeFollowers, placeTokens } from '../../stores/tokenStacking';
import { countTurnMoveIn } from '../../stores/turnMovesSlice';
import type { TokenEntity } from '../../types';
import type { DropState, MoveContext } from './moveCheck.ts';
import type { MoveState } from './playerMoves.ts';
import { cameAlong, settled, type Follower, type PutDown, type Settled } from './playerWays.ts';

/** A token a player put down, and those that came along behind it, the last first. */
export interface Landing extends Settled {
  readonly behind: readonly Settled[];
}

/** What putting `token` down at `down` moves: the token, and those that follow it (`cameAlong`, whose `held` and `before` these are). */
export function landingOf(context: MoveContext, state: DropState, token: TokenEntity, down: PutDown, held: ReadonlySet<string>, before?: ReadonlyMap<string, Follower>): Landing {
  const behind = cameAlong(context, state, token, down.path, held, before).map((follower) => settled(context, state, follower));
  return { ...down, id: token.id, distance: context.turnMove?.(token.id, down.path) ?? null, behind: behind.reverse() };
}

/**
 * Writes landings into a store draft, as the GM's own drop would: the tokens put down on top of all
 * others and up or down the stairs they were put on, those that came along right under them and on
 * their level. How far each moved is counted in the same write, so undo gives it back.
 */
export function writeLandings(draft: MoveState, landings: readonly Landing[]): void {
  const behind = landings.flatMap((landing) => landing.behind);
  const place = ({ id, at }: Settled): { id: string; x: number; y: number } => ({ id, x: at.x, y: at.y });
  if (behind.length > 0) placeFollowers(draft, behind.map(place));
  placeTokens(draft, landings.map(place));
  for (const { id, distance } of [...behind, ...landings]) if (distance !== null) countTurnMoveIn(draft, [id], distance);
}
