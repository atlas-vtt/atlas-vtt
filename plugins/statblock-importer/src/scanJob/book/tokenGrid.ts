import type { BookDraft, Crop, DraftStatblock, DraftToken } from './bookDraft';
import { importList, itemKey, statblockStatus, tokenStatus } from './importList';
import { statblocksOfTokens } from './statblockTokens';

/**
 * The tokens an import makes of a book, whichever way they came: the squares drawn as tokens, and the squares picked as
 * a statblock's art, which make a token each. A picture of the vault makes none here: it may be that of a token the user
 * has. Pure.
 */

export type GridToken = {
  /** What it is known by in the grid, and open in the strip as. */
  readonly key: string;
  readonly crop: Crop;
  /** The statblock it is the token of; `null` for one of its own. */
  readonly statblock: DraftStatblock | null;
} & ({ readonly kind: 'token'; readonly token: DraftToken } | { readonly kind: 'art'; readonly statblock: DraftStatblock });

export interface TokenGrid {
  readonly waiting: readonly GridToken[];
  readonly done: readonly GridToken[];
  /** The keys of all of them, in the one order both keep. */
  readonly order: readonly string[];
}

const pageOf = ({ crop }: GridToken): number => crop.page;
const [own, whole] = [new WeakMap<BookDraft, TokenGrid>(), new WeakMap<BookDraft, TokenGrid>()];

function made(draft: BookDraft, art: boolean): TokenGrid {
  const listed = (statblock: DraftStatblock): boolean => statblockStatus(draft, statblock) !== null;
  const statblocks = statblocksOfTokens(draft);
  const tokens = draft.tokens.map((token): GridToken => {
    const statblock = statblocks.get(token.id);
    return { key: itemKey('token', token.id), kind: 'token', token, crop: token.crop, statblock: statblock && listed(statblock) ? statblock : null };
  });
  const arts = art ? draft.statblocks.flatMap((statblock): GridToken[] => (statblock.art?.kind === 'crop' && listed(statblock) ? [{ key: itemKey('statblock', statblock.id), kind: 'art', statblock, crop: statblock.art.crop }] : [])) : [];
  const waits = (each: GridToken): boolean => (each.kind === 'token' ? tokenStatus(draft, each.token) : statblockStatus(draft, each.statblock)) === 'waiting';
  const all = [...tokens, ...arts].sort((a, b) => pageOf(a) - pageOf(b));
  return { waiting: all.filter(waits), done: all.filter((each) => !waits(each)), order: all.map(({ key }) => key) };
}

/** The book's tokens in the order of their pages, those the next import makes and those earlier ones made; `art`: with those made of statblocks' art. */
export function tokenGrid(draft: BookDraft, art: boolean): TokenGrid {
  const grids = art ? whole : own;
  const grid = grids.get(draft) ?? made(draft, art);
  grids.set(draft, grid);
  return grid;
}

/** How many statblocks wait for the next import, and how many tokens. */
export const waitingIn = (draft: BookDraft): { readonly statblocks: number; readonly tokens: number } => ({ statblocks: importList(draft).statblocks.length, tokens: tokenGrid(draft, true).waiting.length });
