/**
 * Tokens that follow another (`BaseToken.follows`): a familiar behind its wizard, a mule behind the
 * party. A follower comes along behind on the way its leader takes; who may move it, how far and up
 * to which wall is asked of it alone, by whoever moves the leader.
 */

import type { TokenEntity } from '../types';

type Tokens = Readonly<Record<string, TokenEntity>>;

/**
 * The tokens that come along when `leaderId` moves, in the order they walk in: its followers, then
 * theirs, each once. One that `stays` is not among them, nor is anything behind it.
 */
export function followersOf(tokens: Tokens, leaderId: string, stays: (token: TokenEntity) => boolean = () => false): TokenEntity[] {
  const queue: TokenEntity[] = [];
  const seen = new Set([leaderId]);
  const all = Object.values(tokens).filter((token) => token.follows !== undefined);
  if (all.length === 0) return queue;
  for (let leaders = [leaderId]; leaders.length > 0;) {
    const next = all.filter((token) => leaders.includes(token.follows!) && !seen.has(token.id) && !stays(token));
    for (const token of next) seen.add(token.id);
    queue.push(...next);
    leaders = next.map(({ id }) => id);
  }
  return queue;
}

/** The tokens `ids`, and all that come along when one of them moves. */
export function withFollowers(tokens: Tokens, ids: Iterable<string>): TokenEntity[] {
  const behind = new Map<string, TokenEntity[]>();
  for (const token of Object.values(tokens)) {
    if (token.follows !== undefined) behind.set(token.follows, [...(behind.get(token.follows) ?? []), token]);
  }
  // Grows while it is walked: a set takes each token once, a ring of a damaged file too
  const found = new Set([...ids].flatMap((id) => tokens[id] ?? []));
  for (const token of found) for (const follower of behind.get(token.id) ?? []) found.add(follower);
  return [...found];
}

/** Whether `id` may follow `leaderId`: another token of the map that does not itself follow `id`, on whatever way round. */
export function mayFollow(tokens: Tokens, id: string, leaderId: string): boolean {
  if (tokens[id] === undefined || tokens[leaderId] === undefined) return false;
  const seen = new Set<string>();
  for (let at: string | undefined = leaderId; at !== undefined && !seen.has(at); at = tokens[at]?.follows) {
    if (at === id) return false;
    seen.add(at);
  }
  return true;
}

/** How far behind its leader each of `queue` walks, in cells: one after another, each clear of the one before it. */
export function placesInQueue(leader: Pick<TokenEntity, 'size'>, queue: readonly Pick<TokenEntity, 'size'>[]): number[] {
  let behind = 0;
  let before = leader;
  return queue.map((token) => {
    behind += Math.max(1, ((before.size || 1) + (token.size || 1)) / 2);
    before = token;
    return behind;
  });
}
