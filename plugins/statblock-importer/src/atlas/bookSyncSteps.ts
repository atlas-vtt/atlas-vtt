import type { LibrarySnapshot } from '../library/BookLibrary';
import type { LibraryBook } from '../library/libraryModel';
import type { AtlasBookSummary, AtlasBookUpsert } from './atlasBooks';
import { PROVIDER_ID } from './bookProvider';

/**
 * What the book sync does next, decided from what holds at that moment: the importer's books, Atlas's books as last
 * listed, and what the sync remembers of its agreements with Atlas. Pure: `BookSync` acts on one step, records what
 * Atlas answered, and decides again.
 */

/**
 * A book worked on goes in again with when, at most this often: a reading moves its time on every page, and each
 * hand-in rewrites Atlas's books file. The last time is handed in once the wait is over.
 */
export const WORKED_EVERY_MS = 5_000;

/** A call Atlas refused is asked again after this wait, doubled at each refusal in a row up to `REST_MOST_MS`. */
export const REST_FIRST_MS = 1_000;
export const REST_MOST_MS = 30_000;

/** One book as Atlas's library holds it. */
export function bookForAtlas(book: LibraryBook, coverPath: (sha256: string) => string): AtlasBookUpsert {
  return {
    id: book.sha256,
    name: book.title,
    collectionId: book.collectionId,
    coverPath: book.cover ? coverPath(book.sha256) : null,
    pdfPath: book.pdf.kind === 'vault' ? book.pdf.path : null,
    workedAt: book.changedAt,
    aspect: book.aspect,
  };
}

/** The books as Atlas's library holds them: a book without a collection stays where Atlas has it (the default collection for a new one). */
export function booksForAtlas(books: readonly LibraryBook[], coverPath: (sha256: string) => string): AtlasBookUpsert[] {
  return books.map((book) => bookForAtlas(book, coverPath));
}

/** Who sets a book's collection now. */
export type CollectionVerdict =
  /** Both sides name the same collection. */
  | { readonly kind: 'agreed' }
  /** Atlas takes the book naming this collection, or none (it stays where Atlas has it, or goes to the default collection). */
  | { readonly kind: 'handIn'; readonly collectionId: string | null }
  /** The importer's entry takes Atlas's collection. */
  | { readonly kind: 'take'; readonly collectionId: string }
  /** The importer was given Atlas's collection already and could not take it: nothing more to do. */
  | { readonly kind: 'given' };

/** What the sync remembers of a book's collection in the importer. */
export interface BookCollection {
  /** The importer's collection as the sync last saw it change. */
  readonly seen: string | null;
  /** The user chose a collection in the importer since the two sides last agreed (for a book the importer held at its start, since then). */
  readonly chosen: boolean;
  /** Atlas's collection the importer was last given. */
  readonly given: string | null;
}

/**
 * Who sets a book's collection: `importer` is the importer's entry, `atlas` Atlas's place (`null`: Atlas does not hold
 * the book), `memory` what the sync knows of the entry (`undefined` for a book it has not seen yet), `collections` the
 * collections Atlas lists (`null` while it has not read them).
 *
 * Atlas's place stands for a book it holds, unless the user chose a collection in the importer since the two sides last
 * agreed: a move of the user's in Atlas reaches the entry at once and agrees, so an entry that still differs was chosen
 * after it. A hand-in names only a collection Atlas lists; a choice of the user's waits until Atlas has read its
 * collections, which a hand-in naming none has it do. A book Atlas holds in a collection it no longer lists (renamed or
 * deleted) is Atlas's to place: it is handed in naming none, and Atlas says where it put it. No collection known in the
 * importer never moves a book.
 */
export function collectionVerdict(importer: string | null, atlas: string | null, memory: Pick<BookCollection, 'chosen' | 'given'> | undefined, collections: ReadonlySet<string> | null): CollectionVerdict {
  const listed = (collection: string | null): collection is string => collection !== null && collections?.has(collection) === true;
  const gone = (collection: string | null): boolean => collection !== null && collections !== null && !collections.has(collection);
  const chosen = memory?.chosen ?? true;
  if (atlas !== null && importer === atlas) return gone(atlas) ? { kind: 'handIn', collectionId: null } : { kind: 'agreed' };
  if (atlas === null) return { kind: 'handIn', collectionId: listed(importer) ? importer : null };
  if (chosen && listed(importer)) return { kind: 'handIn', collectionId: importer };
  if ((chosen && importer !== null && collections === null) || gone(atlas)) return { kind: 'handIn', collectionId: null };
  return memory?.given === atlas ? { kind: 'given' } : { kind: 'take', collectionId: atlas };
}

/**
 * The sync's memory of the books' collections after the library changed to `library`: a book whose collection changed
 * counts as chosen in the importer, and was given nothing of Atlas's since; a book new since `before` counts as chosen
 * where it came with a collection, as an add to a collection does; `null` for `before` is the library's first reading,
 * where nothing counts as chosen.
 */
export function seenNow(library: LibrarySnapshot, before: ReadonlyMap<string, BookCollection> | null): ReadonlyMap<string, BookCollection> {
  return new Map(library.books.map((book): [string, BookCollection] => {
    const known = before?.get(book.sha256);
    if (!known) return [book.sha256, { seen: book.collectionId, chosen: before !== null && book.collectionId !== null, given: null }];
    return [book.sha256, known.seen === book.collectionId ? known : { seen: book.collectionId, chosen: true, given: null }];
  }));
}

/** The memory once both sides name the same collection for the books where Atlas's last list shows it so. */
export function agreements(library: LibrarySnapshot, listed: ReadonlyMap<string, AtlasBookSummary>, known: ReadonlyMap<string, BookCollection>): ReadonlyMap<string, BookCollection> {
  const agreed = library.books.filter((book) => known.get(book.sha256)?.chosen && book.collectionId !== null && listed.get(book.sha256)?.collectionId === book.collectionId);
  if (agreed.length === 0) return known;
  const next = new Map(known);
  for (const book of agreed) next.set(book.sha256, { seen: book.collectionId, chosen: false, given: null });
  return next;
}

/** What Atlas took of a book at its last hand-in: what it shows of it, when it was worked on, when it went in, the collection it named, and where Atlas listed it then. */
export interface TakenBook {
  readonly name: string;
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  readonly aspect: number | null;
  readonly workedAt: number;
  readonly at: number;
  readonly named: string | null;
  readonly listed: string | null;
}

/** Records what Atlas took of `book` on hand-in without serializing it. */
export function takenOf(book: AtlasBookUpsert, at: number, listed: string | null): TakenBook {
  return { name: book.name, coverPath: book.coverPath, pdfPath: book.pdfPath, aspect: book.aspect ?? null, workedAt: book.workedAt, at, named: book.collectionId, listed };
}

/** What the sync knows of the Atlas it hands books to. */
export interface AtlasKnown {
  /** Atlas's books as last listed; `null` before a list was answered. */
  readonly listed: ReadonlyMap<string, AtlasBookSummary> | null;
  /** Either side changed since the last list. */
  readonly stale: boolean;
  /** A trailing list is needed once the ready mutations finish (e.g., to discover default collections or updated names). */
  readonly needList: boolean;
  /** Books handed in without a collection while absent from `listed`; skipped until the trailing list places them. */
  readonly unlisted: ReadonlySet<string>;
  readonly taken: ReadonlyMap<string, TakenBook>;
  /** Calls Atlas refused, by `callKey`, each with when it may be asked again. */
  readonly resting: ReadonlyMap<string, number>;
}

export type SyncStep =
  | { readonly kind: 'list' }
  | { readonly kind: 'handIn'; readonly book: AtlasBookUpsert }
  | { readonly kind: 'remove'; readonly id: string }
  /** Changes only the importer: its entry takes Atlas's collection. */
  | { readonly kind: 'take'; readonly id: string; readonly collectionId: string }
  /** Nothing can be done before `until`: a refused call rests, or a book's time waits to go in. */
  | { readonly kind: 'wait'; readonly until: number }
  | { readonly kind: 'idle' };

export type AtlasCall = Extract<SyncStep, { readonly kind: 'list' | 'handIn' | 'remove' }>;

/** The key a call rests under once Atlas refused it. */
export function callKey(call: AtlasCall): string {
  if (call.kind === 'list') return 'list';
  return call.kind === 'handIn' ? `in:${call.book.id}` : `out:${call.id}`;
}

/** What Atlas shows of a book besides its collection and when it was worked on. */
export function shownOf(book: AtlasBookUpsert): string {
  return JSON.stringify([book.name, book.coverPath, book.pdfPath, book.aspect ?? null]);
}

/** When the book's time goes in: `now` where what Atlas shows of it changed, the end of its wait, or `null` for never. */
function fieldsDue(taken: TakenBook | undefined, book: LibraryBook, coverPath: (sha256: string) => string, now: number): number | null {
  if (!taken) return now;
  const cover = book.cover ? coverPath(book.sha256) : null;
  const pdf = book.pdf.kind === 'vault' ? book.pdf.path : null;
  if (taken.name !== book.title || taken.coverPath !== cover || taken.pdfPath !== pdf || taken.aspect !== book.aspect) return now;
  if (taken.workedAt === book.changedAt) return null;
  return Math.max(now, taken.at + WORKED_EVERY_MS);
}

/** What the next step is decided from besides the library and Atlas's books. */
export interface StepContext {
  readonly known: ReadonlyMap<string, BookCollection>;
  /** The collections Atlas's library has now; `null` while it does not say (it has not read them yet). */
  readonly collections: ReadonlySet<string> | null;
  readonly coverPath: (sha256: string) => string;
  readonly now: number;
}

/**
 * The one next step: a list where Atlas's is missing or older than a change; then, book by book, Atlas's collection
 * into the importer, or a hand-in where the collection or what Atlas shows of the book differs; then a book of the
 * importer's that it no longer holds taken out of Atlas. A refused call is skipped while it rests, and the others go on.
 */
export function nextStep(library: LibrarySnapshot, atlas: AtlasKnown, { known, collections, coverPath, now }: StepContext): SyncStep {
  const waits: number[] = [];
  const ready = (key: string, due = now): boolean => {
    const until = Math.max(due, atlas.resting.get(key) ?? 0);
    if (until > now) waits.push(until);
    return until <= now;
  };
  const wait = (): SyncStep => (waits.length > 0 ? { kind: 'wait', until: Math.min(...waits) } : { kind: 'idle' });
  const { listed } = atlas;
  if (!listed || atlas.stale) return ready('list') ? { kind: 'list' } : wait();
  // Before its entries are read the library holds no book, and Atlas would lose every one.
  if (!library.loaded) return { kind: 'idle' };
  for (const book of library.books) {
    if (atlas.unlisted.has(book.sha256)) continue;
    const place = listed.get(book.sha256)?.collectionId ?? null;
    const verdict = collectionVerdict(book.collectionId, place, known.get(book.sha256), collections);
    if (verdict.kind === 'take') return { kind: 'take', id: book.sha256, collectionId: verdict.collectionId };
    const taken = atlas.taken.get(book.sha256);
    // While Atlas's collections are unread, a book Atlas holds is handed in naming none once for where Atlas has it: Atlas
    // reads its collections then and places it, or it stays there. Once they are read, Atlas places one it holds in a
    // collection it does not list at each hand-in.
    const placed = verdict.kind === 'handIn' && verdict.collectionId === null && place !== null && collections === null && taken?.named === null && taken.listed === place;
    const due = verdict.kind === 'handIn' && !placed ? now : fieldsDue(taken, book, coverPath, now);
    if (due !== null && ready(`in:${book.sha256}`, due)) {
      return { kind: 'handIn', book: { ...bookForAtlas(book, coverPath), collectionId: verdict.kind === 'handIn' ? verdict.collectionId : null } };
    }
  }
  const held = new Set(library.books.map((book) => book.sha256));
  for (const book of listed.values()) {
    if (book.provider === PROVIDER_ID && !held.has(book.id) && ready(`out:${book.id}`)) return { kind: 'remove', id: book.id };
  }
  if (atlas.needList) return ready('list') ? { kind: 'list' } : wait();
  return wait();
}

/** The wait before a call Atlas refused `refusals` times in a row is asked again. */
export function restAfter(refusals: number): number {
  return Math.min(REST_MOST_MS, REST_FIRST_MS * 2 ** Math.max(0, refusals - 1));
}

/** Mutable sync link fields updated incrementally after an Atlas mutation (`handIn` or `remove`). */
export interface MutableLinkState {
  listed: Map<string, AtlasBookSummary> | null;
  stale: boolean;
  needList: boolean;
  namesDirty: boolean;
  readonly unlisted: Set<string>;
  readonly taken: Map<string, TakenBook>;
  readonly told: ReadonlySet<string>;
  readonly relist: boolean;
}

/** Applies a successful `handIn` or `remove` to `link` without forcing an immediate `books.list()` between every book. */
export function applyMutation(link: MutableLinkState, call: Exclude<AtlasCall, { readonly kind: 'list' }>, now: number): void {
  const external = link.told.size > 0 || link.relist;
  if (call.kind === 'remove') {
    link.taken.delete(call.id);
    link.unlisted.delete(call.id);
    if (link.listed?.delete(call.id)) link.namesDirty = true;
    if (external) link.stale = true;
    else link.needList = true;
    return;
  }
  const { book } = call;
  const before = link.listed?.get(book.id);
  link.taken.set(book.id, takenOf(book, now, before?.collectionId ?? null));
  if (external) {
    link.stale = true;
    return;
  }
  link.needList = true;
  if (before) {
    const collectionId = book.collectionId ?? before.collectionId;
    if (before.collectionId !== collectionId || before.provider !== PROVIDER_ID) {
      link.listed?.set(book.id, { ...before, provider: PROVIDER_ID, collectionId });
    }
  } else if (book.collectionId !== null) {
    link.listed?.set(book.id, { id: book.id, provider: PROVIDER_ID, name: book.name, collectionId: book.collectionId });
    link.namesDirty = true;
  } else {
    link.unlisted.add(book.id);
  }
}
