import { TFile } from 'obsidian';
import type { BookSession } from '../book/BookSession';
import type { BookSessions, ProbeAdd } from '../book/BookSessions';
import type { Ticket } from '../book/BookLives';
import { t } from '../i18n';
import type { AddSteps } from '../library/bookAdds';
import type { BookLibrary } from '../library/BookLibrary';
import { placeAdded } from '../library/bookPlacing';
import type { Covers } from '../library/covers';
import { aspectOf, type LibraryBook } from '../library/libraryModel';
import type { KeptPdf } from '../library/vaultCopy';
import { extractsIn } from './extracts';
import { unaddedText } from './unopenedText';
import { showNotice } from '../ui/notice/notices';

/**
 * Where each step of an add ends, 0 to 1, as its card on Atlas's Books tab shows it: a PDF from outside the vault is
 * copied in, its bytes hashed, its pages opened, its cover drawn; Atlas's taking the book in is the rest. A copy and a
 * hash move by the bytes done.
 */
const COPIED = 0.4;
const HASHED = 0.75;
const OPENED = 0.85;
const COVERED = 0.95;
/** A step that moves by its bytes is told again once it has moved this much: it hears of every part. */
const TELL_EVERY = 0.01;
/** The longest an add waits for its cover and for Atlas to hold the book: its card then gives way to the book's regardless. */
export const SETTLE_LIMIT_MS = 10_000;

/** What came of an add: a new book, a book the library held already, or none (the PDF could not be opened, or the book was forgotten meanwhile). */
export type AddedAs = 'added' | 'held' | 'none';

export interface AddingParts {
  readonly library: Pick<BookLibrary, 'load' | 'getSnapshot' | 'choose'>;
  readonly sessions: Pick<BookSessions, 'get' | 'lives'>;
  readonly covers: Pick<Covers, 'settled'>;
  /** Opens the vault's PDF as its book's job, under the add's ticket, a book new to the library in the add's collection; `null` where it cannot be opened. */
  readonly probe: (pdf: TFile, ticket: Ticket, add: ProbeAdd) => Promise<BookSession | null>;
  /**
   * Keeps a PDF from outside the vault in it, for `collectionId`, telling `copied` how many of its bytes are in: the
   * vault's file of a PDF it holds already where it is that PDF. Throws where it cannot be copied whole.
   */
  readonly keep: (file: File, collectionId: string, copied: (bytes: number) => void) => Promise<KeptPdf>;
  readonly collectionName: (collectionId: string) => string;
  /** Resolves once Atlas holds what the library holds now. */
  readonly handedIn: () => Promise<void>;
  /** The book's PDF was opened for the add alone: its worker rests in time (`BookRests.opened`). */
  readonly opened: (sha256: string) => void;
}

/** The PDF added: one of the vault, or one from outside it, which is kept in the vault for the collection it is added to. */
export type AddedPdf =
  | { readonly source: TFile; readonly collectionId: string | null }
  | { readonly source: File; readonly collectionId: string };

export type AddRequest = AddedPdf & {
  /** Taken as the add was asked for: a forget of the book asked for since drops it, though it waited its turn. */
  readonly ticket: Ticket;
  /**
   * Added because it lies in a watched folder, which the user did not ask for: a book the library holds already stays
   * where it is, and the add tells nothing but a PDF that cannot be opened.
   */
  readonly watched: boolean;
};

function fromOutside(pdf: AddedPdf): pdf is Extract<AddedPdf, { readonly source: File }> {
  return !(pdf.source instanceof TFile);
}

/** A step from `from` to `to` that moves by the share of its bytes done; what it says is the add's progress. */
type BytesStep = (from: number, to: number) => (done: number, total: number) => void;

function bytesSteps(steps: AddSteps): BytesStep {
  let told = 0;
  return (from, to) => (done, total) => {
    const progress = from + (to - from) * Math.min(1, done / Math.max(1, total));
    if (progress - told < TELL_EVERY) return;
    told = progress;
    steps.step(progress);
  };
}

/** The vault's PDF the add adds: a PDF from outside the vault copied in first; `null`, said to the user, where it could not be. */
async function inVault(parts: AddingParts, pdf: AddedPdf, copied: (done: number, total: number) => void): Promise<KeptPdf | null> {
  if (!fromOutside(pdf)) return { file: pdf.source, drop: () => Promise.resolve() };
  const { source } = pdf;
  try {
    return await parts.keep(source, pdf.collectionId, (bytes) => copied(bytes, source.size));
  } catch (error: unknown) {
    console.error('[Atlas Books] The PDF could not be copied into the vault', error);
    showNotice(t('library.unadded.copy', { file: source.name }));
    return null;
  }
}

/** `work`, or the end of `limitMs`, whichever comes first. */
function within(work: Promise<void>, limitMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, limitMs);
    const done = (): void => {
      window.clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });
}

/**
 * Adds a PDF as a book: opened as its book's job, put in the collection, its cover drawn, and handed to Atlas; it is
 * not opened to read. Each step says how far it came, so the book's card on Atlas's Books tab follows it until Atlas
 * holds the book itself. The add is the user's, so a book the library held already moves into that collection, and the
 * user is told so; a watched folder's add leaves it.
 */
export async function addPdf(parts: AddingParts, request: AddRequest, steps: AddSteps): Promise<AddedAs> {
  const { source, ticket, collectionId } = request;
  await parts.library.load();
  const before = parts.library.getSnapshot().books;
  const along = bytesSteps(steps);
  const pdf = await inVault(parts, request, along(0, COPIED));
  if (!pdf) return 'none';
  const read = along(source instanceof TFile ? 0 : COPIED, HASHED);
  const job = await parts.probe(pdf.file, ticket, {
    collectionId, read,
    unavailable: (file) => showNotice(t('reader.unopened.unavailable', { file })),
    unopened: (file, why) => showNotice(unaddedText(file, why)),
  });
  if (!job) {
    await pdf.drop();
    return 'none';
  }
  try {
    const added = await placed(parts, request, job, before, steps);
    // The book was forgotten while it was added: no copy of it stays.
    if (added === 'none') await pdf.drop();
    return added;
  } finally {
    parts.opened(job.sha256);
  }
}

/** The opened book put in its collection, its cover drawn and handed to Atlas (`addPdf`). */
async function placed(parts: AddingParts, { source, ticket, collectionId, watched }: AddRequest, job: BookSession, before: readonly LibraryBook[], steps: AddSteps): Promise<AddedAs> {
  const book = { id: job.sha256, aspect: aspectOf(job.document.pageSize(0)) };
  steps.step(OPENED, book);
  const held = before.some((book) => book.sha256 === job.sha256);
  if (watched && held) return 'held';
  if (collectionId !== null) {
    const added = await placeAdded(parts.library, parts.sessions, { job, before, collectionId, ticket });
    if (!added) return 'none';
    if (added.moved) showNotice(t('library.movedTo', { title: added.moved.title, collection: parts.collectionName(collectionId) }));
  } else if (parts.sessions.get(job.sessionId) !== job || parts.sessions.lives.forgottenSince(job.sha256, ticket)) return 'none';
  if (!watched && extractsIn(job) && !job.extractable) showNotice(t('reader.noExtraction.notice', { file: source.name }));
  await within(parts.covers.settled(job.sha256), SETTLE_LIMIT_MS);
  steps.step(COVERED, book);
  await within(parts.handedIn(), SETTLE_LIMIT_MS);
  return held ? 'held' : 'added';
}
