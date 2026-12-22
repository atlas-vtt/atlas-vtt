import { followersOf } from '../../tokens/followers';
import type { TokenEntity } from '../../types';
import { wayPath, type Point, type WayStep } from '../movement/index.ts';
import type { DropState, MoveContext } from './moveCheck.ts';
import { ownWay, wayRules, type Follower } from './playerWays.ts';

/** A player's drag the GM follows: whose, which token (by GM id and by the id the player knows), where it was taken from, and its way since. */
export interface LiveDrag {
  readonly from: string;
  readonly alias: string;
  readonly tokenId: string;
  readonly start: Point;
  way: WayStep | null;
  /** The tokens that came along behind it so far, by GM id. */
  followers: Map<string, Follower>;
  lastAt: number;
}

/** The players' drags under way. A token is in one of them at most: held by it, or come along behind the one it holds. */
export class LiveDrags {
  private readonly drags = new Map<string, LiveDrag>();

  get size(): number {
    return this.drags.size;
  }

  /** The tokens held themselves, by GM id. */
  held(): string[] {
    return [...this.drags.keys()];
  }

  /** Those, and the tokens that came along behind them. */
  tokenIds(): string[] {
    return this.all().flatMap(({ tokenId, followers }) => [tokenId, ...followers.keys()]);
  }

  all(): LiveDrag[] {
    return [...this.drags.values()];
  }

  /** The player's drag of the token they know by `alias`. */
  find(from: string, alias: string): LiveDrag | undefined {
    return this.all().find((live) => live.from === from && live.alias === alias);
  }

  /** The drag that holds a token or brings it along. */
  of(tokenId: string): LiveDrag | undefined {
    return this.drags.get(tokenId) ?? this.all().find(({ followers }) => followers.has(tokenId));
  }

  /** The way of each token held: from where it was taken, through its corners, to where it would land. */
  ways(): Map<string, readonly Point[]> {
    return new Map(this.all().flatMap(({ tokenId, way }) => (way === null ? [] : [[tokenId, wayPath(way.way)] as const])));
  }

  /**
   * Begins a player's drag of a token; null where a drag holds it already. One that came along behind
   * another is taken by itself from now on, as from where it stood before that: with the way it went
   * since, and with those behind it.
   */
  take(from: string, alias: string, token: TokenEntity, context: MoveContext, state: DropState, now: number): LiveDrag | null {
    if (this.drags.has(token.id)) return null;
    const leader = this.of(token.id);
    const came = leader?.followers.get(token.id);
    const followers = new Map<string, Follower>();
    for (const { id } of leader === undefined ? [] : followersOf(context.tokens, token.id)) {
      const follower = leader?.followers.get(id);
      if (follower !== undefined) followers.set(id, follower);
    }
    for (const id of [token.id, ...followers.keys()]) leader?.followers.delete(id);
    const live: LiveDrag = {
      from, alias, tokenId: token.id, start: came?.start ?? { x: token.x, y: token.y }, way: came === undefined ? null : ownWay(came, wayRules(context, state, token)), followers, lastAt: now,
    };
    this.drags.set(token.id, live);
    return live;
  }

  delete({ tokenId }: LiveDrag): void {
    this.drags.delete(tokenId);
  }

  clear(): void {
    this.drags.clear();
  }
}
