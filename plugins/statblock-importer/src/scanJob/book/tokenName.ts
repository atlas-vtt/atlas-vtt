import { statblockName } from '../scanJobTypes';
import type { BookDraft, Crop, DraftStatblock, DraftToken } from './bookDraft';

/** `name` where none of the book's tokens has it, else it `counted` from 2 on, the first none has. Pure. */
export function freeTokenName(tokens: readonly Pick<DraftToken, 'name'>[], name: string, counted: (count: number) => string): string {
  const taken = new Set(tokens.map((token) => token.name));
  if (!taken.has(name)) return name;
  for (let count = 2; ; count++) {
    const each = counted(count);
    if (!taken.has(each)) return each;
  }
}

/**
 * The statblock a new token is drawn for, whose name it starts with: the named one that comes next below its square on
 * its page (art stands above its statblock), one in the square's column before one beside it; `null` for none. Pure.
 */
export function drawnFor(draft: Pick<BookDraft, 'statblocks'>, crop: Crop): { readonly id: string; readonly name: string } | null {
  const [x0, top, x1] = crop.rect;
  const below = draft.statblocks.filter((statblock) => statblock.page === crop.page && statblock.rect[1] >= top && statblockName(statblock) !== null);
  const inColumn = below.filter((statblock) => statblock.rect[0] < x1 && statblock.rect[2] > x0);
  const nearest = (list: readonly DraftStatblock[]): DraftStatblock | undefined => [...list].sort((a, b) => a.rect[1] - b.rect[1])[0];
  const next = nearest(inColumn) ?? nearest(below);
  const name = next && statblockName(next);
  return next && name ? { id: next.id, name } : null;
}
