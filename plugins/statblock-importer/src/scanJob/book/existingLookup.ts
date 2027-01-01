import type { TokenLibrary } from '../../atlas/atlasLibrary';
import type { NoteVault } from '../noteWriter';
import { frontmatterImage, noteFrontmatter, STATBLOCK_KEY, tidyProperties } from '../noteText';
import type { BookDraft } from './bookDraft';
import type { PlanNames } from './bookPlan';
import { findMatches, noteCandidates, writesUnrecorded, type CollectionToken, type FolderNote, type Matches } from './existingMatches';

/**
 * The notes and tokens a save of `draft` would write again, read where it writes: the statblock
 * notes of its folder named as its notes would be, and the tokens of the library when `tokens`
 * is Atlas's. A note that cannot be read is no statblock note. A save that writes no statblock not recorded
 * yet matches nothing, and reads and lists nothing.
 */
export async function lookExisting(vault: NoteVault, tokens: TokenLibrary | null, draft: BookDraft, names: PlanNames): Promise<Matches> {
  if (!writesUnrecorded(draft, names)) return [];
  const folderNames = vault.fileNames(draft.folder, 'md');
  const read = await Promise.all(noteCandidates(draft, names, folderNames).map(async (path): Promise<FolderNote | null> => {
    const text = await vault.read(path);
    const frontmatter = text === null ? null : noteFrontmatter(text);
    if (frontmatter?.[STATBLOCK_KEY] !== true) return null;
    const image = frontmatterImage(frontmatter);
    return { path, properties: tidyProperties(frontmatter), image, pictured: image !== null && vault.exists(image) };
  }));
  return findMatches(draft, names, { folderNames, notes: read.filter((note): note is FolderNote => note !== null), tokens: tokens && draft.collectionId !== null ? await tokensOf(vault, tokens, draft.collectionId) : null });
}

/** Every token of the library, those of `collectionId` first: one the user moved to another collection is found there. */
async function tokensOf(vault: NoteVault, tokens: TokenLibrary, collectionId: string): Promise<readonly CollectionToken[]> {
  const others = tokens.collections().map(({ id }) => id).filter((id) => id !== collectionId);
  const listed = await Promise.all([collectionId, ...others].map(async (id) => (await tokens.list(id)).map((token): CollectionToken => ({
    ...token, linksNote: token.statblockPath !== null && vault.exists(token.statblockPath), ...(id === collectionId ? {} : { elsewhere: true }),
  }))));
  return listed.flat();
}
