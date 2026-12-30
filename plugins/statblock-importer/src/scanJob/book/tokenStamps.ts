import type { LibraryTokenSummary, TokenLibrary } from '../../atlas/atlasLibrary';
import { bytesFingerprint } from '../fingerprint';
import type { NoteVault } from '../noteWriter';
import type { LibraryNow } from './libraryTokens';

/**
 * How the tokens an import made stood as it ended, by Atlas's ids, so what the user does with one in Atlas since is told:
 * such a token is theirs, and an undo of the import leaves it.
 */
export type TokenStamps = ReadonlyMap<string, string>;

/** When Atlas last changed it; of an Atlas that does not say, all it tells of the token, with its picture. */
async function stampOf(vault: Pick<NoteVault, 'readBinary'>, { modifiedAt, name, imagePath, statblockPath, tags }: LibraryTokenSummary): Promise<string> {
  if (modifiedAt !== undefined) return String(modifiedAt);
  const picture = await vault.readBinary(imagePath).catch(() => null);
  return JSON.stringify([name, imagePath, statblockPath, tags, picture && bytesFingerprint(picture)]);
}

/** The stamps of the tokens `ids` names that `atlas` holds. */
export async function stampsIn(vault: Pick<NoteVault, 'readBinary'>, atlas: LibraryNow, ids: readonly string[]): Promise<TokenStamps> {
  return new Map(await Promise.all(ids.flatMap((id) => {
    const token = atlas.get(id);
    return token ? [stampOf(vault, token).then((stamp) => [id, stamp] as const)] : [];
  })));
}

/** The stamps of tokens just made, each by its id with the collection it was made in: only those collections are listed. */
export async function stampsOfMade(vault: Pick<NoteVault, 'readBinary'>, tokens: TokenLibrary, madeIn: ReadonlyMap<string, string>): Promise<TokenStamps> {
  const listed = await Promise.all([...new Set(madeIn.values())].map((id) => tokens.list(id)));
  return stampsIn(vault, new Map(listed.flat().map((token) => [token.id, token])), [...madeIn.keys()]);
}
