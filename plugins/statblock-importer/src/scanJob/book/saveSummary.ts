import { withoutExtension } from '../noteNames';
import { collectionName, type TokenLibrary } from '../../atlas/atlasLibrary';
import type { LeftOut, SavedNote, SaveSummary } from '../../extract/extractionState';
import { statblockName } from '../scanJobTypes';
import type { Matches } from './existingMatches';
import type { BookSaveResult } from './bookSave';
import { fileKey, inSaveScope, isBlank, type BookDraft, type LibraryToken, type SavedRecord, type WrittenFile } from './bookDraft';
import { withToken } from './statblockTokens';

/** What tells a written file apart from how an earlier import left it: where it is, what was written and what it was made from. */
function fileState(file: WrittenFile): string {
  return JSON.stringify([file.path, file.written, file.made, file.image ?? null]);
}

function tokenState(token: LibraryToken): string {
  return JSON.stringify([token.tokenId, token.imagePath, token.made]);
}

/** Where an import's tokens of the library went (`ids`): made in the chosen collection or in others, or changed where they lie. */
function libraryOf(ids: readonly string[], made: ReadonlyMap<string, string> | undefined, chosen: string | null, tokens: TokenLibrary | null): NonNullable<SaveSummary['library']> {
  const into = new Map<string | null, number>();
  for (const id of ids) {
    if (made && !made.has(id)) continue;
    const collection = made?.get(id) ?? chosen;
    into.set(collection, (into.get(collection) ?? 0) + 1);
  }
  const madeHere = into.get(chosen) ?? 0;
  const updated = ids.length - [...into.values()].reduce((sum, each) => sum + each, 0);
  const elsewhere = [...into].filter(([collection]) => collection !== chosen).map(([collection, count]) => ({ collection: collectionName(tokens, collection), tokens: count }));
  return { tokens: ids.length, collection: madeHere > 0 ? collectionName(tokens, chosen) : null, ...(updated > 0 ? { updated } : {}), ...(elsewhere.length > 0 ? { elsewhere } : {}) };
}

/** The ticked statblocks nothing was written of. */
function leftOutOf({ statblocks, saveScope }: BookDraft, skipped: Matches): LeftOut[] {
  if (saveScope === 'tokens') return [];
  const isSkipped = new Set(skipped.map(({ id }) => id));
  return statblocks.filter(({ included }) => included).flatMap((statblock): LeftOut[] => {
    const why = isBlank(statblock) ? 'empty' : isSkipped.has(statblock.id) ? 'skipped' : null;
    return why ? [{ name: statblockName(statblock), page: statblock.page, why }] : [];
  });
}

/** The ticked statblocks an import of tokens alone passed over that no import has written yet. */
function notYetOf({ statblocks, saveScope, saved }: BookDraft): number {
  if (saveScope !== 'tokens') return 0;
  const imported = new Set(saved.flatMap(({ of }) => (of.kind === 'note' ? [of.id] : [])));
  return statblocks.filter((statblock) => inSaveScope(statblock, 'ticked') && !imported.has(statblock.id)).length;
}

/** The records of `after` that `before` did not hold as they are now. */
function madeNow<T extends { readonly of: Parameters<typeof fileKey>[0] }>(before: readonly T[], after: readonly T[], stateOf: (each: T) => string): T[] {
  const was = new Map(before.map((each) => [fileKey(each.of), stateOf(each)]));
  return after.filter((each) => was.get(fileKey(each.of)) !== stateOf(each));
}

/**
 * What this import made or changed, from the book's records before and after it: notes, pictures and tokens beside
 * the notes, and tokens of Atlas's library, each token once though a statblock and a token drawn on the page both
 * use it. What earlier imports made and this one left as it was is not counted. Of the library's tokens, those it
 * did not make (`made`, by Atlas's ids, each with the collection it was made in; all where not given) it changed
 * where they lie; those it made are counted by the collection they were made in, the chosen one's (`collection`)
 * apart from others an import tried before in another left (`elsewhere`). A note is said to be written, added to or left as
 * the user has it, and every ticked statblock nothing was written of is named with the reason; `skipped`: those the user chose to skip.
 */
export function saveSummary(before: SavedRecord, after: BookDraft, tokens: TokenLibrary | null, result: Pick<BookSaveResult, 'patched' | 'conflicts' | 'keptPictures'> & { readonly unchangedTokens?: number }, made?: ReadonlyMap<string, string>, skipped: Matches = []): SaveSummary {
  const files = madeNow(before.saved, after.saved, fileState);
  const count = (kind: string): number => files.filter((file) => file.of.kind === kind).length;
  const inLibrary = new Set(madeNow(before.library, after.library, tokenState).map((token) => token.tokenId));
  const linked = tokens ? withToken(after) : new Set<string>();
  const written = new Set(files.map((file) => file.path));
  const howOf = (path: string): 'written' | 'merged' | 'kept' | null => (result.patched.includes(path) ? 'merged' : written.has(path) ? 'written' : [...result.conflicts, ...result.keptPictures].includes(path) ? 'kept' : null);
  const notes = after.saved.flatMap((file): SavedNote[] => {
    const how = file.of.kind === 'note' ? howOf(file.path) : null;
    if (file.of.kind !== 'note' || how === null) return [];
    return [{ name: withoutExtension(file.path.slice(file.path.lastIndexOf('/') + 1)), path: file.path, token: linked.has(file.of.id), ...(how === 'written' ? {} : { how }) }];
  });
  const notYet = notYetOf(after);
  return {
    statblocks: notes.filter((note) => note.how === undefined).length,
    notes,
    leftOut: leftOutOf(after, skipped),
    withoutArt: after.saveScope === 'art' ? after.statblocks.filter((statblock) => inSaveScope(statblock, 'ticked') && !inSaveScope(statblock, 'art')).length : 0,
    ...(notYet > 0 ? { notYet } : {}),
    pictures: count('art'),
    tokens: count('token'),
    folder: after.folder,
    library: inLibrary.size > 0 ? libraryOf([...inLibrary], made, after.collectionId, tokens) : null,
    ...(result.unchangedTokens ? { unchanged: result.unchangedTokens } : {}),
    patched: result.patched.length,
    conflicts: result.conflicts.length,
    keptPictures: result.keptPictures.length,
  };
}
