import type { BookDraft } from '../scanJob/book/bookDraft';
import type { KeptReading } from '../scanJob/reading/keptReading';
import type { ReaderRecord } from '../read/readerTypes';
import { entryOfParts, parseCatalogue, parseOldCollections, type BookEntry } from './bookEntry';
import type { BookFiles } from './bookFiles';
import { readWhole, type BookAdapter } from './diskFiles';

/** Where the collections books were added to were kept before the entries; read once, never written. */
const OLD_COLLECTIONS = 'book-collections.json';
/** Bounded concurrency for rebuilding missing catalogue entries from per-book files on recovery/migration. */
const RECONCILE_BATCH = 16;

export interface ReconcileFolders {
  readonly drafts: BookFiles<BookDraft>;
  readonly readings: BookFiles<KeptReading>;
  readonly readers: BookFiles<ReaderRecord>;
}

export interface ReconciledStore {
  readonly entries: Map<string, BookEntry>;
  readonly kept: ReadonlyMap<string, BookEntry> | null;
  readonly changed: boolean;
}

/**
 * Reads `books.json` alongside the per-book folders, pruning entries whose files are all gone and rebuilding missing
 * entries in bounded parallel batches by reading only the folders that actually hold each book.
 */
export async function reconcileStore(adapter: BookAdapter, dir: string, catalogue: string, folders: ReconcileFolders): Promise<ReconciledStore> {
  const [kept, draftHashes, readingHashes, readerHashes] = await Promise.all([
    readWhole(adapter, catalogue, parseCatalogue, 'book catalogue'),
    folders.drafts.hashes(),
    folders.readings.hashes(),
    folders.readers.hashes(),
  ]);
  const books = new Set([...draftHashes, ...readingHashes, ...readerHashes]);
  const entries = new Map([...(kept ?? [])].filter(([sha256]) => books.has(sha256)));
  const missing = [...books].filter((sha256) => !entries.has(sha256));
  const collections = missing.length > 0
    ? (await readWhole(adapter, `${dir}/${OLD_COLLECTIONS}`, parseOldCollections, 'collections file')) ?? new Map<string, string>()
    : new Map<string, string>();
  for (let start = 0; start < missing.length; start += RECONCILE_BATCH) {
    const built = await Promise.all(missing.slice(start, start + RECONCILE_BATCH).map(async (sha256) => {
      const hasDraft = draftHashes.has(sha256);
      const hasReading = readingHashes.has(sha256);
      const hasReader = readerHashes.has(sha256);
      const [draft, reading, record, draftAt, readingAt, readerAt] = await Promise.all([
        hasDraft ? folders.drafts.read(sha256) : null,
        hasReading ? folders.readings.read(sha256) : null,
        hasReader ? folders.readers.read(sha256) : null,
        hasDraft ? folders.drafts.changedAt(sha256) : 0,
        hasReading ? folders.readings.changedAt(sha256) : 0,
        hasReader ? folders.readers.changedAt(sha256) : 0,
      ]);
      return entryOfParts({ draft, reading, opened: record?.pdf ?? null, collectionId: collections.get(sha256) ?? null, changedAt: [draftAt, readingAt, readerAt] });
    }));
    for (const entry of built) if (entry) entries.set(entry.pdf.sha256, entry);
  }
  return { entries, kept, changed: !kept || missing.length > 0 || entries.size !== kept.size };
}
