import { nameKey, pathIn, safeNoteName } from '../noteNames';
import type { NoteProperties } from '../noteText';
import { statblockName } from '../scanJobTypes';
import { fileKey, inSaveScope, type BookDraft, type DraftStatblock } from './bookDraft';
import type { PlanNames } from './bookPlan';
import { drawnTokens, makesInitials } from './statblockTokens';

/**
 * Notes and tokens a save would write again: an earlier import of the book made them, but the
 * draft no longer records it (it was dropped, forgotten, read afresh or made on another device).
 * Only what the draft records nothing of is looked for. A statblock's note is the statblock note in
 * the book's folder under the name the save would give it if that note were not there; its token is
 * the token linked to that note, in whatever collection the user keeps it by now, else one of its name
 * in the collection the save puts tokens into whose note the vault holds no more. Each note and token is found for one statblock at most. A token drawn on the pages is
 * never looked for: a token of its name is another book's or the user's own, and its import makes a
 * new one beside it. Pure: the vault and Atlas are read at the boundary (`existingLookup`).
 */

/** A statblock note of the book's folder. */
export interface FolderNote {
  readonly path: string;
  /** Its properties without the picture (`tidyProperties`). */
  readonly properties: NoteProperties;
  readonly image: string | null;
  /** The vault has the picture its `image` names, so it can be the statblock's art. */
  readonly pictured: boolean;
}

/** A token of Atlas's library. */
export interface CollectionToken {
  readonly id: string;
  readonly name: string;
  readonly imagePath: string;
  readonly statblockPath: string | null;
  /** Its `statblockPath` names a note the vault holds. */
  readonly linksNote: boolean;
  /** It lies in another collection than the one the save puts tokens into. */
  readonly elsewhere?: true;
}

/** What the vault and Atlas hold where a save writes. */
export interface ExistingPlaces {
  /** Names, without extension, of the markdown files in the draft's folder. */
  readonly folderNames: readonly string[];
  /** The statblock notes among them that a statblock could be written as (`noteCandidates`). */
  readonly notes: readonly FolderNote[];
  /** The library's tokens, those of the collection the save puts tokens into first; `null` where the save makes no tokens in Atlas's library. */
  readonly tokens: readonly CollectionToken[] | null;
}

interface StatblockFound {
  readonly kind: 'statblock';
  readonly id: string;
  readonly name: string;
}

/** A statblock this save would write that exists already. */
export type ExistingMatch =
  | (StatblockFound & { readonly note: FolderNote; readonly token: CollectionToken | null })
  | (StatblockFound & { readonly note: null; readonly token: CollectionToken });

export type Matches = readonly ExistingMatch[];

/**
 * What the user answers when a save would write what exists already: link it into the book and
 * write over it in place, write copies beside it, or leave it out of this save. `cancel` writes nothing.
 */
export type ExistingAnswer = 'replace' | 'keepBoth' | 'skip' | 'cancel';

/** A statblock this save writes that the draft records nothing of. */
interface Unrecorded {
  readonly statblock: DraftStatblock;
  readonly name: string;
  /** Its note's name before a number is added to make it free. */
  readonly noteName: string;
}

function recordedKeys(draft: BookDraft): Set<string> {
  return new Set([...draft.saved, ...draft.library].map((each) => fileKey(each.of)));
}

/** Whether a save of `draft` writes a statblock that is not recorded yet, the only kind an existing note or token is matched to. */
export function writesUnrecorded(draft: BookDraft, names: PlanNames): boolean {
  return unrecorded(draft, names).length > 0;
}

function unrecorded(draft: BookDraft, names: PlanNames): Unrecorded[] {
  const recorded = recordedKeys(draft);
  return draft.statblocks
    .filter((statblock) => inSaveScope(statblock, draft.saveScope) && !recorded.has(fileKey({ kind: 'note', id: statblock.id })) && !recorded.has(fileKey({ kind: 'art', id: statblock.id })))
    .map((statblock) => {
      const name = statblockName(statblock) ?? names.unnamed;
      return { statblock, name, noteName: safeNoteName(name, names.unnamed) };
    });
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}

/** "name", "name 2", "name 3", …: the names a save tries for a note, as `freeName` does. */
function numbered(name: string, count: number): string {
  return count === 1 ? name : `${name} ${count}`;
}

/** The paths in the draft's folder whose notes must be read to find matches: those named as a statblock's note would be. */
export function noteCandidates(draft: BookDraft, names: PlanNames, folderNames: readonly string[]): string[] {
  const wanted = new Set(unrecorded(draft, names).map((each) => nameKey(each.noteName)));
  return folderNames.filter((name) => {
    const lower = nameKey(name);
    const numberedOf = /^(.*) \d+$/.exec(lower)?.[1];
    return wanted.has(lower) || (numberedOf !== undefined && wanted.has(numberedOf));
  }).map((name) => pathIn(draft.folder, `${name}.md`));
}

/**
 * Each statblock's note and the path its note has or will have. The names are tried in the order
 * the save tries them: one recorded or taken here is passed over, as is a file that is no statblock
 * note; the first statblock note found is the statblock's, and the first free name is where its
 * new note would go.
 */
function notesOf(draft: BookDraft, wanted: readonly Unrecorded[], places: ExistingPlaces): { readonly note: FolderNote | null; readonly path: string }[] {
  const taken = new Set(draft.saved.filter((file) => file.of.kind === 'note').map((file) => nameKey(baseName(file.path))));
  const existing = new Set(places.folderNames.map(nameKey));
  const notes = new Map(places.notes.map((note) => [nameKey(baseName(note.path)), note]));
  return wanted.map(({ noteName }) => {
    for (let count = 1; ; count++) {
      const name = numbered(noteName, count);
      const key = nameKey(name);
      if (taken.has(key)) continue;
      const note = notes.get(key);
      if (note || !existing.has(key)) {
        taken.add(key);
        return { note: note ?? null, path: note?.path ?? pathIn(draft.folder, `${name}.md`) };
      }
    }
  });
}

/** Finds the first token `fits` takes that no save recorded and nothing found yet. */
function tokenFinder(draft: BookDraft, tokens: readonly CollectionToken[]): (fits: (token: CollectionToken) => boolean) => CollectionToken | null {
  const taken = new Set(draft.library.map((token) => token.tokenId));
  return (fits) => {
    const token = tokens.find((candidate) => !taken.has(candidate.id) && fits(candidate)) ?? null;
    if (token) taken.add(token.id);
    return token;
  };
}

export function findMatches(draft: BookDraft, names: PlanNames, places: ExistingPlaces): Matches {
  const wanted = unrecorded(draft, names);
  const notes = notesOf(draft, wanted, places);
  const tokens = places.tokens;
  const statblockTokens: (CollectionToken | null)[] = wanted.map(() => null);
  if (tokens) {
    const find = tokenFinder(draft, tokens);
    // A token linked to another note the vault holds belongs to that note, whatever its name, and one linked to none is
    // the user's own or a starter: every token an import made of a statblock was linked to its note.
    const byName = (name: string) => (token: CollectionToken): boolean => token.name === name && !token.elsewhere && token.statblockPath !== null && !token.linksNote;
    // One drawn on the pages for a statblock is made anew; without it a statblock makes a token of its art, its note's picture included, or of its initials.
    const drawn = drawnTokens(draft);
    const makesToken = wanted.map((each, index) => each.statblock.art !== null || notes[index]?.note?.pictured === true || (makesInitials(draft) && !drawn.has(each.statblock.id)));
    wanted.forEach((_, index) => {
      if (makesToken[index]) statblockTokens[index] = find((token) => token.statblockPath === notes[index]?.path);
    });
    wanted.forEach((each, index) => {
      if (makesToken[index] && !statblockTokens[index]) statblockTokens[index] = find(byName(each.name));
    });
  }
  return wanted.flatMap((each, index): ExistingMatch[] => {
    const note = notes[index]?.note ?? null;
    const token = statblockTokens[index] ?? null;
    const found = { kind: 'statblock', id: each.statblock.id, name: each.name } as const;
    if (note) return [{ ...found, note, token }];
    return token ? [{ ...found, note: null, token }] : [];
  });
}
