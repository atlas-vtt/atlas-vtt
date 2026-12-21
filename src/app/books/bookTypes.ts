/**
 * A PDF book another plugin (its provider) reads statblocks and tokens from, kept in Atlas's library as an asset of
 * one collection. Books live in their own device-local file (`booksFile.ts`), never in the asset index or a
 * collection's folder, so no bundle, transfer of files or older Atlas ever sees them.
 */
export interface BookAsset {
  /** The PDF's SHA-256, as the provider names it. */
  readonly id: string;
  readonly type: 'book';
  /** The provider's name for the book, as its last upsert said. */
  readonly name: string;
  /** The user's own name for the book, which the provider's upserts never change; null shows the provider's. */
  readonly customName: string | null;
  /** The collection's id, which is its folder's name. */
  readonly collection: string;
  /** The collection's uid when the book went there: it finds the collection again after a rename. */
  readonly collectionUid: string | null;
  /** Relative folder path inside the collection's Books tab (e.g. "Core/Rules"); omitted at the top level. */
  readonly folder?: string;
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly modifiedAt: number;
  /** A vault or adapter path of the cover picture; null until the provider has drawn one. */
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  /** The cover's width over its height, as the provider gave it; null until it does. */
  readonly aspect: number | null;
  /** The id of the plugin that provides the book. */
  readonly provider: string;
}

/** The name the library shows for a book: the user's own, else the provider's. */
export function bookName(book: Pick<BookAsset, 'name' | 'customName'>): string {
  return book.customName ?? book.name;
}

/** What a provider says of one of its books. */
export interface BookInput {
  readonly id: string;
  readonly name: string;
  /** Null: the provider does not know; the book stays where it is. */
  readonly collectionId: string | null;
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  /** When the provider says the book was last worked on; null where it says nothing, and Atlas's own change stamps it. */
  readonly workedAt: number | null;
  /** The cover's width over its height; left out, the book keeps the one it has. */
  readonly aspect?: number | null | undefined;
}

/** A collection as books are placed in it: by id, and by uid across a rename. */
export interface CollectionPlace {
  readonly id: string;
  readonly uid: string | null;
}
