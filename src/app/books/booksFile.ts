import { ATLAS_VTT_DIR } from '../services/assetPaths';
import { temporaryOf } from '../plugin/wholeFiles';
import { isFiniteNumber, isRecord, isStringArray } from '../utils/guards';
import type { BookAsset } from './bookTypes';
import { currentProviderId } from './bookProviderIds';

/**
 * Books are kept per device beside the asset index, in the hidden folder sync tools skip: they mirror what their
 * provider keeps in its own plugin folder (drafts, readings, covers), which is per device too, so a synced list would
 * show another device's books without their covers and let each device's provider remove the other's books. No
 * Atlas before books reads this file; the asset index stays without them, since an older Atlas drops index entries
 * of a type it does not know on its next save (`AssetService.withoutBookkeeping`).
 */
export const BOOKS_FILE = `${ATLAS_VTT_DIR}/.atlas-data/books.json`;

/** What a whole write writes first (`writeWhole`). */
export const BOOKS_TEMPORARY_FILE = temporaryOf(BOOKS_FILE);


/** The format this version writes. A file with a higher one is read and never written over. */
export const BOOKS_FORMAT = 1;

/** What a books file's text holds: its books, or why it is no books file. */
export type BooksText =
  | {
    readonly kind: 'books';
    readonly books: readonly BookAsset[];
    /** Written by a newer Atlas: this version reads it and leaves it alone. */
    readonly newer: boolean;
    /** Entries of this format that are no book were left out: the file is kept aside before a write drops them. */
    readonly partial: boolean;
  }
  | { readonly kind: 'unusable'; readonly error: Error };

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** Relative folder path inside a collection's Books tab: trimmed, normalized slashes, never escaping its root. */
function folderOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const segments = value.replace(/\\/g, '/').split('/').map((part) => part.trim()).filter((part) => part !== '' && part !== '.');
  if (segments.length === 0 || segments.some((part) => part === '..')) return undefined;
  return segments.join('/');
}

function bookOf(value: unknown): BookAsset | null {
  if (!isRecord(value)) return null;
  const { id, name, collection, tags, createdAt, modifiedAt, provider } = value;
  if (typeof id !== 'string' || id === '' || typeof name !== 'string' || typeof collection !== 'string' || collection === '') return null;
  if (typeof provider !== 'string' || provider === '' || !isFiniteNumber(createdAt)) return null;
  const folder = folderOf(value.folder);
  return {
    id,
    type: 'book',
    name,
    customName: stringOrNull(value.customName),
    collection,
    collectionUid: stringOrNull(value.collectionUid),
    ...(folder !== undefined && { folder }),
    tags: isStringArray(tags) ? tags : [],
    createdAt,
    modifiedAt: isFiniteNumber(modifiedAt) ? modifiedAt : createdAt,
    coverPath: stringOrNull(value.coverPath),
    pdfPath: stringOrNull(value.pdfPath),
    aspect: isFiniteNumber(value.aspect) && value.aspect > 0 ? value.aspect : null,
    provider: currentProviderId(provider),
  };
}

const unusable = (reason: string): BooksText => ({ kind: 'unusable', error: new Error(`The books file ${reason}.`) });

/** Reads a books file's text; never throws. */
export function readBooksText(text: string): BooksText {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return unusable(text.trim() === '' ? 'is empty' : 'is no JSON, or cut off');
  }
  if (!isRecord(parsed)) return unusable('holds no books');
  const newer = isFiniteNumber(parsed.format) && parsed.format > BOOKS_FORMAT;
  if (!Array.isArray(parsed.books)) return newer ? { kind: 'books', books: [], newer, partial: false } : unusable('holds no list of books');
  const books = parsed.books.flatMap((entry: unknown) => bookOf(entry) ?? []);
  return { kind: 'books', books, newer, partial: books.length < parsed.books.length };
}

export function serializeBooks(books: Iterable<BookAsset>): string {
  return `${JSON.stringify({ format: BOOKS_FORMAT, books: [...books] }, null, 2)}\n`;
}
