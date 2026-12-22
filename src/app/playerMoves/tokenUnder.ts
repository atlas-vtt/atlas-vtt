import type { TokenEntity } from '../types';
import { pilePlaces } from '../stores/tokenStacking';

interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * The token among `ids` a press at `point` takes: the topmost of those it lies on, else the nearest one
 * no further than `slack` from the press, for a finger that lands beside a small token. Only `ids` count,
 * so a token on top of them that players may not move, or do not see, neither takes the press nor shows.
 */
export function tokenUnder(point: Point, tokens: Readonly<Record<string, TokenEntity>>, ids: Iterable<string>, cell: number, slack: number): string | null {
  const pile = pilePlaces(tokens);
  let topmost: { id: string; place: number } | null = null;
  let nearest: { id: string; gap: number } | null = null;
  for (const id of ids) {
    const token = tokens[id];
    if (!token) continue;
    const gap = Math.hypot(token.x - point.x, token.y - point.y) - ((token.size || 1) * cell) / 2;
    const place = pile.get(id) ?? 0;
    if (gap <= 0 && (topmost === null || place > topmost.place)) topmost = { id, place };
    if (gap <= slack && (nearest === null || gap < nearest.gap)) nearest = { id, gap };
  }
  return (topmost ?? nearest)?.id ?? null;
}
