import { placeOf, placeRequested, type PlacementContext } from './bookPlacement';
import type { BookMap } from './BookStore';
import type { BookAsset, BookInput, CollectionPlace } from './bookTypes';

/** The edits `BookStore.edit` applies: pure, each changing only the books it names and stamping them. */

/**
 * A provider's book taken in: new, or the stored one with what the provider says of it, its tags and the user's name for it kept. Its modified
 * date is when the provider says it was last worked on, or a change made in Atlas since; a provider that says
 * nothing has the change stamped.
 */
export function upsertBook(books: BookMap, input: BookInput, provider: string, context: PlacementContext, now: number): BookAsset {
  const existing = books.get(input.id);
  const place = placeRequested(input.collectionId, existing, context);
  const fields = {
    name: input.name,
    collection: place.id,
    collectionUid: place.uid,
    coverPath: input.coverPath,
    pdfPath: input.pdfPath,
    aspect: input.aspect === undefined ? existing?.aspect ?? null : input.aspect,
    provider,
  };
  const workedAt = input.workedAt === null ? null : Math.max(existing?.modifiedAt ?? 0, input.workedAt);
  const unchanged = existing && (Object.keys(fields) as (keyof typeof fields)[]).every((key) => existing[key] === fields[key]);
  if (unchanged && (workedAt === null || workedAt === existing.modifiedAt)) return existing;
  const folder = existing && existing.collection === place.id ? existing.folder : undefined;
  const book: BookAsset = {
    id: input.id, type: 'book', customName: existing?.customName ?? null, ...(folder !== undefined && { folder }), tags: existing?.tags ?? [], createdAt: existing?.createdAt ?? now, ...fields, modifiedAt: workedAt ?? now,
  };
  books.set(book.id, book);
  return book;
}

function changeEach(books: BookMap, ids: Iterable<string>, change: (book: BookAsset) => BookAsset | null): BookAsset[] {
  const changed: BookAsset[] = [];
  for (const id of ids) {
    const book = books.get(id);
    const next = book ? change(book) : null;
    if (!next) continue;
    books.set(id, next);
    changed.push(next);
  }
  return changed;
}

/** Moves the books to `place`; those already there stay as they are. Moving to another collection clears the old folder. */
export function moveBooks(books: BookMap, ids: Iterable<string>, place: CollectionPlace, now: number): BookAsset[] {
  return changeEach(books, ids, (book) => {
    if (book.collection === place.id) return null;
    const { folder: _removed, ...rest } = book;
    return { ...rest, collection: place.id, collectionUid: place.uid, modifiedAt: now };
  });
}

/** Places the books in `folder` (relative to their collection's Books tab, or null for the top level). Returns those that moved. */
export function moveBooksToFolder(books: BookMap, ids: Iterable<string>, folder: string | null, now: number): BookAsset[] {
  const nextFolder = folder && folder.trim() !== '' ? folder.trim() : undefined;
  return changeEach(books, ids, (book) => {
    if (book.folder === nextFolder) return null;
    const { folder: _removed, ...rest } = book;
    return nextFolder !== undefined ? { ...rest, folder: nextFolder, modifiedAt: now } : { ...rest, modifiedAt: now };
  });
}

/** Updates books inside `from` (or its subfolders) in `collection` after that folder was renamed or moved to `to` (null: top level). */
export function relocateBookFolder(books: BookMap, collection: string, from: string, to: string | null, now: number): BookAsset[] {
  const prefix = `${from}/`;
  const target = to && to.trim() !== '' ? to.trim() : null;
  return changeEach(books, [...books.keys()], (book) => {
    if (book.collection !== collection || !book.folder) return null;
    let nextFolder: string | undefined;
    if (book.folder === from) nextFolder = target ?? undefined;
    else if (book.folder.startsWith(prefix)) nextFolder = target ? `${target}/${book.folder.slice(prefix.length)}` : book.folder.slice(prefix.length);
    else return null;
    if (nextFolder === book.folder) return null;
    const { folder: _removed, ...rest } = book;
    return nextFolder !== undefined ? { ...rest, folder: nextFolder, modifiedAt: now } : { ...rest, modifiedAt: now };
  });
}

/**
 * Gives a book the user's own name. An empty name, or the provider's own, takes the user's name away, so the book
 * shows the provider's name and follows it again. Returns the book, or null where there is none.
 */
export function renameBook(books: BookMap, id: string, name: string, now: number): BookAsset | null {
  const book = books.get(id);
  if (!book) return null;
  const trimmed = name.trim();
  const customName = trimmed === '' || trimmed === book.name ? null : trimmed;
  if (customName === book.customName) return book;
  const renamed = { ...book, customName, modifiedAt: now };
  books.set(id, renamed);
  return renamed;
}

/** Gives each book named its tags. */
export function setBookTags(books: BookMap, changes: readonly { id: string; tags: readonly string[] }[], now: number): void {
  const tagsOf = new Map(changes.map((change) => [change.id, change.tags]));
  changeEach(books, tagsOf.keys(), (book) => {
    const tags = tagsOf.get(book.id) ?? book.tags;
    return sameTags(tags, book.tags) ? null : { ...book, tags: [...tags], modifiedAt: now };
  });
}

/** Rewrites the tags of a collection's books, as a tag renamed or deleted there asks. */
export function retagBooks(books: BookMap, collection: string, retag: (tags: readonly string[]) => readonly string[], now: number): void {
  const inCollection = [...books.values()].filter((book) => book.collection === collection).map((book) => ({ id: book.id, tags: retag(book.tags) }));
  setBookTags(books, inCollection, now);
}

/** Removes the books named; returns those that were there. */
export function removeBooks(books: BookMap, ids: Iterable<string>): BookAsset[] {
  return [...ids].flatMap((id) => {
    const book = books.get(id);
    if (!book) return [];
    books.delete(id);
    return [book];
  });
}

/**
 * Puts books taken out back as they were. Where a book came in again since (its provider handed it in), it keeps what
 * came in, and the user's name and tags come back onto it where it has none.
 */
export function returnBooks(books: BookMap, returning: readonly BookAsset[]): void {
  for (const book of returning) {
    const present = books.get(book.id);
    if (!present) {
      books.set(book.id, book);
      continue;
    }
    const customName = present.customName ?? book.customName;
    const folder = present.folder ?? (present.collection === book.collection ? book.folder : undefined);
    const tags = present.tags.length > 0 || book.tags.length === 0 ? present.tags : book.tags;
    if (customName !== present.customName || folder !== present.folder || tags !== present.tags) {
      books.set(book.id, { ...present, customName, ...(folder !== undefined && { folder }), tags });
    }
  }
}

/** Places every book in its collection as the library has it now (`placeOf`); returns the books whose collection changed. */
export function placeBooks(books: BookMap, context: PlacementContext, now: number): BookAsset[] {
  const moved: BookAsset[] = [];
  changeEach(books, [...books.keys()], (book) => {
    const place = placeOf(book, context);
    if (place.id === book.collection && place.uid === book.collectionUid) return null;
    if (place.id === book.collection) return { ...book, collectionUid: place.uid };
    // A renamed collection keeps its vault folder (and subfolders); a deleted collection moves books to the default collection's root.
    const renamed = book.collectionUid !== null && place.uid === book.collectionUid;
    const { folder, ...rest } = book;
    const next: BookAsset = { ...rest, ...(renamed && folder !== undefined && { folder }), collection: place.id, collectionUid: place.uid, modifiedAt: now };
    moved.push(next);
    return next;
  });
  return moved;
}

function sameTags(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag, index) => tag === b[index]);
}
