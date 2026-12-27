/** Atlas's token ring over the picture a token is made from (Atlas's `libraryTokens.ring`), read by shape. */

import { isRecord } from './apiShape';

/** A circle over a picture, in fractions of the picture's side from its top-left corner. */
export interface PictureCircle {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/** Where Atlas's token ring lies over a picture handed to `create` or `update`: the art shows inside `opening` only. */
export interface TokenRing {
  readonly opening: PictureCircle;
  readonly outer: PictureCircle;
  /** The ring's own picture as a URL, centred on `outer` and as wide, at its own proportions; absent where Atlas hands none. */
  readonly picture?: string;
}

function circleOf(value: unknown): PictureCircle | null {
  if (!isRecord(value)) return null;
  const { x, y, radius } = value;
  const finite = (part: unknown): part is number => typeof part === 'number' && Number.isFinite(part);
  return finite(x) && finite(y) && finite(radius) && radius > 0 ? { x, y, radius } : null;
}

/** `libraryTokens.ring()` of Atlas's API as it answers now; `null` where Atlas has none or answers no ring. */
export function ringOf(tokens: unknown): TokenRing | null {
  const ring = isRecord(tokens) ? tokens.ring : undefined;
  if (typeof ring !== 'function') return null;
  try {
    const answer: unknown = Reflect.apply(ring, tokens, []);
    const opening = isRecord(answer) ? circleOf(answer.opening) : null;
    const outer = isRecord(answer) ? circleOf(answer.outer) : null;
    const picture = isRecord(answer) && typeof answer.picture === 'string' && answer.picture !== '' ? { picture: answer.picture } : {};
    return opening && outer ? { opening, outer, ...picture } : null;
  } catch {
    return null;
  }
}

const sameCircle = (a: PictureCircle, b: PictureCircle): boolean => a.x === b.x && a.y === b.y && a.radius === b.radius;

function sameRing(a: TokenRing | null, b: TokenRing | null): boolean {
  if (a === null || b === null) return a === b;
  return sameCircle(a.opening, b.opening) && sameCircle(a.outer, b.outer) && a.picture === b.picture;
}

/**
 * Reads `libraryTokens.ring()` at each call, since the user can change Atlas's default ring at any time and Atlas tells
 * nobody. Atlas makes a new answer at each call; an answer equal to the last is handed back as the last object, so a
 * render or a style that depends on the ring stays as it is.
 */
export function ringReader(tokens: unknown): () => TokenRing | null {
  let last: TokenRing | null = null;
  return () => {
    const now = ringOf(tokens);
    if (!sameRing(now, last)) last = now;
    return last;
  };
}
