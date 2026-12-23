import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { pdfOf, type DraftPdf } from '../book/pdfRecord';
import { systemChoiceOf, type SystemChoice } from '../extract/bookSystem';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { saveStateOf, type SaveState } from '../scanJob/book/saveState';
import { readShare, type KeptReading } from '../scanJob/reading/keptReading';

/**
 * A book as the library lists it without opening any of its files: its PDF, the collection it is in, when it was added
 * and last worked on, and how far it has come. Building and parsing are pure.
 */

export type BookProgress =
  /** Opened to read, and never searched for statblocks. */
  | { readonly kind: 'unread' }
  /** Read, and waiting for its template to be chosen; a book that held no statblock stays, so the user sees it and forgets it themselves. */
  | { readonly kind: 'read'; readonly found: number }
  /** Its reading stopped partway; `share` from 0 to 1. */
  | { readonly kind: 'stopped'; readonly share: number; readonly found: number }
  | { readonly kind: 'draft'; readonly statblocks: number; readonly withArt: number; readonly save: SaveState };

export interface BookEntry {
  /** The PDF as last opened; its `vaultPath` is where the book's PDF lies, as far as the importer knows. */
  readonly pdf: DraftPdf;
  /** The Atlas collection the book is in; `null` for none known, which leaves it where Atlas has it. */
  readonly collectionId: string | null;
  readonly addedAt: number;
  readonly workedAt: number;
  /**
   * When the book was first opened; `null` for a book added and not opened since, which is new. Absent in every entry
   * kept before this was recorded, which counts as opened, so no library turns new at once.
   */
  readonly openedAt?: number | null;
  readonly progress: BookProgress;
  /** The game system the user chose for the book; absent where they chose none, as in every entry kept before the choice. */
  readonly system?: SystemChoice;
}

export function draftProgress(draft: BookDraft): BookProgress {
  return { kind: 'draft', statblocks: draft.statblocks.length, withArt: draft.statblocks.filter((statblock) => statblock.art !== null).length, save: saveStateOf(draft) };
}

/** Whether two book progress summaries carry the same values. */
export function sameProgress(a: BookProgress, b: BookProgress): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'unread': return true;
    case 'read': return b.kind === 'read' && a.found === b.found;
    case 'stopped': return b.kind === 'stopped' && a.share === b.share && a.found === b.found;
    case 'draft': return b.kind === 'draft' && a.statblocks === b.statblocks && a.withArt === b.withArt && a.save === b.save;
  }
}

/** A reading says how far the book came only while it has no draft, whose statblocks are the book's then. */
export function readingProgress(reading: KeptReading, before: BookProgress | null): BookProgress {
  if (before?.kind === 'draft') return before;
  const found = reading.statblocks.length;
  return reading.progress.kind === 'complete' ? { kind: 'read', found } : { kind: 'stopped', share: readShare(reading), found };
}

/** The parts of a book's files an entry is first made from: an install from before the entries, or a crash before one was kept. */
export interface BookParts {
  readonly draft: BookDraft | null;
  readonly reading: KeptReading | null;
  readonly opened: DraftPdf | null;
  /** The collection `book-collections.json` kept for the book, from before the entries. */
  readonly collectionId: string | null;
  readonly changedAt: readonly number[];
}

/** The entry of a book whose files say this; `null` where none names its PDF. */
export function entryOfParts({ draft, reading, opened, collectionId, changedAt }: BookParts): BookEntry | null {
  const pdfs = [draft?.pdf, reading?.pdf, opened].filter((pdf): pdf is DraftPdf => pdf !== undefined && pdf !== null);
  const [pdf] = pdfs;
  if (!pdf) return null;
  const vaultPath = pdfs.find((each) => each.vaultPath !== null)?.vaultPath ?? null;
  const known = changedAt.filter((time) => time > 0);
  return {
    pdf: { ...pdf, vaultPath },
    collectionId: draft?.collectionId ?? collectionId,
    addedAt: known.length > 0 ? Math.min(...known) : 0,
    workedAt: known.length > 0 ? Math.max(...known) : 0,
    progress: draft ? draftProgress(draft) : reading ? readingProgress(reading, null) : { kind: 'unread' },
  };
}

const SHA256 = /^[0-9a-f]{64}$/;
const SAVE_STATES: readonly SaveState[] = ['unsaved', 'saved', 'changed'];
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function progressOf(value: unknown): BookProgress | null {
  if (!isPlainRecord(value)) return null;
  switch (value.kind) {
    case 'unread':
      return { kind: 'unread' };
    case 'read':
      return isCount(value.found) ? { kind: 'read', found: value.found } : null;
    case 'stopped':
      return isCount(value.found) && isTime(value.share) ? { kind: 'stopped', share: Math.min(1, Math.max(0, value.share)), found: value.found } : null;
    case 'draft': {
      const save = SAVE_STATES.find((each) => each === value.save);
      return isCount(value.statblocks) && isCount(value.withArt) && save ? { kind: 'draft', statblocks: value.statblocks, withArt: value.withArt, save } : null;
    }
    default:
      return null;
  }
}

/** When the book was first opened as the file keeps it: a time, `null` for not yet, and nothing for anything else, which counts as opened. */
function openedOf(value: unknown): Pick<BookEntry, 'openedAt'> {
  return value === null || isTime(value) ? { openedAt: value } : {};
}

/** Whether the book was added and has not been opened since. */
export function isUnopened(entry: Pick<BookEntry, 'openedAt'> | undefined): boolean {
  return entry?.openedAt === null;
}

function entryOf(value: unknown): BookEntry | null {
  if (!isPlainRecord(value) || !isPlainRecord(value.pdf) || typeof value.pdf.sha256 !== 'string' || !SHA256.test(value.pdf.sha256)) return null;
  const pdf = pdfOf(value.pdf, value.pdf.sha256);
  const progress = progressOf(value.progress);
  const { collectionId, addedAt, workedAt, openedAt } = value;
  if (!pdf || !progress || !(collectionId === null || typeof collectionId === 'string') || !isTime(addedAt) || !isTime(workedAt)) return null;
  const system = systemChoiceOf(value.system);
  // A choice that is none is left out, not the entry: the book is offered the choice again.
  return { pdf, collectionId, addedAt, workedAt, ...openedOf(openedAt), progress, ...(system ? { system } : {}) };
}

export const CATALOGUE_VERSION = 1;

/** The entries the catalogue file keeps, read as untrusted data: an entry that is none is passed over; `null` for no catalogue. */
export function parseCatalogue(text: string): ReadonlyMap<string, BookEntry> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(raw) || raw.version !== CATALOGUE_VERSION || !Array.isArray(raw.books)) return null;
  const entries = raw.books.flatMap((each: unknown) => entryOf(each) ?? []);
  return new Map(entries.map((entry) => [entry.pdf.sha256, entry]));
}

export function catalogueText(entries: ReadonlyMap<string, BookEntry>): string {
  return `${JSON.stringify({ version: CATALOGUE_VERSION, books: [...entries.values()] })}\n`;
}

/** The collections `book-collections.json` kept before the entries, read as untrusted data. */
export function parseOldCollections(text: string): ReadonlyMap<string, string> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return new Map();
  }
  if (!isPlainRecord(raw)) return new Map();
  return new Map(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));
}
