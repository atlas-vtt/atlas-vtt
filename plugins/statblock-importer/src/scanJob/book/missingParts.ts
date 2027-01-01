import { fileKey, type BookDraft, type DraftStatblock } from './bookDraft';
import { madeOfInitials } from './bookPlan';
import { namedPicture, wornToken, type ItemKind } from './importList';
import { makesInitials } from './statblockTokens';

/**
 * What the user does not have of an item that was imported. What they have is not offered for import again: it is in
 * their collection, where they copy or move it. What is told here is what an import would make anew. Pure.
 */

/** `deleted`: its note, or its token or picture, is no longer in the vault; `token`: it was imported without one, as Atlas was off or its options said so. */
export type Missing = 'deleted' | 'token';

export interface WhatIsThere {
  /** Whether the vault holds the file at `path`. A token deleted in Atlas takes its picture with it. */
  readonly holds: (path: string) => boolean;
  /** Atlas's library is there to make tokens in. */
  readonly library: boolean;
}

export function missingOf(draft: BookDraft, kind: ItemKind, id: string, { holds, library }: WhatIsThere): Missing | null {
  const statblock = kind === 'statblock' ? draft.statblocks.find((each) => each.id === id) : undefined;
  const files = kind === 'token' ? pictureOf(draft, { kind: 'token', id }) : statblock ? filesOf(draft, statblock) : [];
  if (files.some((path) => !holds(path))) return 'deleted';
  return library && lacksToken(draft, statblock ?? null, id) ? 'token' : null;
}

/** The library token's picture of an item, else the one written into the vault. */
function pictureOf(draft: BookDraft, of: { readonly kind: 'art' | 'token'; readonly id: string }): string[] {
  const made = draft.library.find((token) => fileKey(token.of) === fileKey(of))?.imagePath ?? draft.saved.find((file) => fileKey(file.of) === fileKey(of))?.path;
  return made === undefined ? [] : [made];
}

function filesOf(draft: BookDraft, statblock: DraftStatblock): string[] {
  const { id } = statblock;
  const named = namedPicture(draft, statblock);
  const initials = named === null ? draft.library.filter(({ of, made }) => of.kind === 'art' && of.id === id && madeOfInitials(made)).map(({ imagePath }) => imagePath) : [named];
  return [...draft.saved.filter(({ of }) => of.kind === 'note' && of.id === id).map(({ path }) => path), ...initials];
}

/** Whether an import would make a token of it that no import made. A picture of the vault may be that of a token the user has. */
function lacksToken(draft: BookDraft, statblock: DraftStatblock | null, id: string): boolean {
  if (statblock?.art?.kind === 'vault') return false;
  const worn = statblock && wornToken(draft, statblock);
  if (statblock && !statblock.art && !worn && !makesInitials(draft)) return false;
  const key = fileKey(statblock && !worn ? { kind: 'art', id } : { kind: 'token', id: worn?.id ?? id });
  return !draft.library.some(({ of }) => fileKey(of) === key);
}
