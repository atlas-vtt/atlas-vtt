import { statblockName } from '../scanJobTypes';
import type { BookDraft, Crop, DraftStatblock, DraftToken } from './bookDraft';

/**
 * The first `numbered` name, counting on from the book's tokens, that none of them has: a removed token's number is
 * not taken twice. Pure.
 */
export function freeTokenName(tokens: readonly Pick<DraftToken, 'name'>[], numbered: (count: number) => string): string {
  const taken = new Set(tokens.map((token) => token.name));
  for (let count = tokens.length + 1; ; count++) {
    const name = numbered(count);
    if (!taken.has(name)) return name;
  }
}

/**
 * The name a new token starts with: that of the statblock that comes next below its square on its
 * page (art stands above its statblock), one in the square's column before one beside it, else
 * `fallback`. Pure.
 */
export function tokenName(draft: BookDraft, crop: Crop, fallback: string): string {
  const [x0, top, x1] = crop.rect;
  const below = draft.statblocks.filter((statblock) => statblock.page === crop.page && statblock.rect[1] >= top);
  const inColumn = below.filter((statblock) => statblock.rect[0] < x1 && statblock.rect[2] > x0);
  const nearest = (list: readonly DraftStatblock[]): DraftStatblock | undefined => [...list].sort((a, b) => a.rect[1] - b.rect[1])[0];
  const next = nearest(inColumn) ?? nearest(below);
  return (next && statblockName(next)) ?? fallback;
}
