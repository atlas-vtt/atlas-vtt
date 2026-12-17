import { ATLAS_VTT_DIR } from '../services/assetPaths';
import { isFiniteNumber, isRecord, isStringArray } from '../utils/guards';
import type { BookAsset } from './bookTypes';

/**
 * Books are kept per device beside the asset index, in the hidden folder sync tools skip: they mirror what their
 * provider keeps in its own plugin folder (drafts, readings, covers), which is per device too, so a synced list would
 * show another device's books without their covers and let each device's provider remove the other's books. No
 * Atlas before books reads this file; the asset index stays without them, since an older Atlas drops index entries
 * of a type it does not know on its next save (`AssetService.withoutBookkeeping`).
 */
export const BOOKS_FILE = `${ATLAS_VTT_DIR}/.atlas-data/books.json`;

/** Written first, then renamed over the file, so a crash never leaves half a list. */
export const BOOKS_TEMPORARY_FILE = `${BOOKS_FILE}.tmp`;

/** The format this version writes. A file with a higher one is read and never written over. */
export const BOOKS_FORMAT = 1;

export interface ReadBooks {
  readonly books: readonly BookAsset[];
  /** Written by a newer Atlas: this version reads it and leaves it alone. */
  readonly newer: boolean;
}

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

function bookOf(value: unknown): BookAsset | null {
  if (!isRecord(value)) return null;
  const { id, name, collection, tags, createdAt, modifiedAt, provider } = value;
  if (typeof id !== 'string' || id === '' || typeof name !== 'string' || typeof collection !== 'string' || collection === '') return null;
  if (typeof provider !== 'string' || provider === '' || !isFiniteNumber(createdAt)) return null;
  return {
    id,
    type: 'book',
    name,
    customName: stringOrNull(value.customName),
    collection,
    collectionUid: stringOrNull(value.collectionUid),
    tags: isStringArray(tags) ? tags : [],
    createdAt,
    modifiedAt: isFiniteNumber(modifiedAt) ? modifiedAt : createdAt,
    coverPath: stringOrNull(value.coverPath),
    pdfPath: stringOrNull(value.pdfPath),
    provider,
  };
}

/** The books a file holds; entries that are no book are left out. Throws for text that is no books file. */
export function parseBooksFile(text: string): ReadBooks {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new Error('The file holds no books.');
  const newer = isFiniteNumber(parsed.format) && parsed.format > BOOKS_FORMAT;
  if (!Array.isArray(parsed.books)) {
    if (newer) return { books: [], newer };
    throw new Error('The file holds no books.');
  }
  return { books: parsed.books.flatMap((entry: unknown) => bookOf(entry) ?? []), newer };
}

export function serializeBooks(books: Iterable<BookAsset>): string {
  return `${JSON.stringify({ format: BOOKS_FORMAT, books: [...books] }, null, 2)}\n`;
}
