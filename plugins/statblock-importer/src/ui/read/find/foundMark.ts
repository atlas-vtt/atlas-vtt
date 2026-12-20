import type { Rect } from '../../../geometry/rect';
import type { FindHit } from './findList';

/**
 * The result gone to, to set apart among the matches marked on its page: the match its line's boxes hold (`rects`),
 * else the first at or under `top` (page points), as a contents entry leads to its title, else the match `index`.
 */
export interface FindMarkHit {
  readonly page: number;
  readonly index: number;
  readonly line?: number;
  readonly rects?: readonly Rect[];
  readonly top?: number;
}

/**
 * What Read marks on its pages for a while after a result was gone to: every match of the query, the one gone to set
 * apart, and with them the words found in place of a typed one (`also`), so what is marked is what was found. `since`
 * is when it was gone to (`performance.now()`): the marks fade by it, on every page alike.
 */
export interface FindMark {
  readonly query: string;
  readonly hit: FindMarkHit | null;
  readonly also?: readonly string[];
  readonly since: number;
}

export function markHitOf(hit: FindHit | undefined): FindMarkHit | null {
  if (!hit) return null;
  if (hit.kind === 'text') return { page: hit.page, index: hit.index, line: hit.line, rects: hit.place.rects };
  if (hit.kind === 'heading') return { page: hit.page, index: 0, ...(hit.place.line !== null ? { line: hit.place.line } : {}), rects: hit.place.rects };
  if (hit.kind === 'contents') return { page: hit.page, index: 0, ...(hit.place.top !== null ? { top: hit.place.top } : {}) };
  return null;
}
