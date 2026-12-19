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
  /** The ring's own picture as a URL, laid over the square around `outer`; absent where Atlas hands none. */
  readonly picture?: string;
}

function circleOf(value: unknown): PictureCircle | null {
  if (!isRecord(value)) return null;
  const { x, y, radius } = value;
  const finite = (part: unknown): part is number => typeof part === 'number' && Number.isFinite(part);
  return finite(x) && finite(y) && finite(radius) && radius > 0 ? { x, y, radius } : null;
}

/** `libraryTokens.ring()` of Atlas's API, asked once since it names a constant of Atlas's drawing; `null` where Atlas has none or answers no ring. */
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
