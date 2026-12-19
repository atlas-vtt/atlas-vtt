import type { BookLives, Hold, Ticket } from '../book/BookLives';
import type { BookSessions } from '../book/BookSessions';
import type { DraftPdf } from '../book/pdfRecord';
import type { BookStore } from '../store/bookStore';
import type { Covers } from './covers';
import type { BookPdf } from './libraryModel';
import type { LibraryVault, PdfChange } from './libraryVault';
import { locatePdf, pdfAtHand, type VaultPdf } from './pdfLocator';
import { workOf } from '../book/bookWork';

/**
 * Where each book's PDF lies: where it last lay, found again by its name and size, else its hash, once moved; a book's
 * PDF in the vault gets its cover drawn. Every look for a book's PDF and every place it is found at runs in the book's
 * life (`BookLives`), so a book forgotten meanwhile gets no place, entry or cover from it.
 */

export interface PdfPlacesDeps {
  readonly books: BookStore;
  readonly sessions: Pick<BookSessions, 'forBook' | 'lives'>;
  readonly covers: Covers;
  /** Page 1 of a vault PDF no job holds, drawn as a cover. */
  readonly coverOf: (sha256: string, data: ArrayBuffer) => Promise<ArrayBuffer>;
  /** The library holds the book: it has an entry and is not being forgotten. */
  readonly held: (sha256: string) => boolean;
  readonly changed: () => void;
}

export class PdfPlaces {
  private readonly places = new Map<string, BookPdf>();
  private vault: LibraryVault | null = null;

  constructor(private readonly deps: PdfPlacesDeps) {}

  private get lives(): BookLives {
    return this.deps.sessions.lives;
  }

  /** Every book's place known. */
  all(): ReadonlyMap<string, BookPdf> {
    return this.places;
  }

  /** Follows the vault's PDFs from now on; what it returns stops. */
  follow(vault: LibraryVault): () => void {
    this.vault = vault;
    return vault.onPdfChange((change) => this.pdfChanged(change));
  }

  /** The book is forgotten: it has no place. Within the book's forget. */
  forgotten(sha256: string): void {
    this.places.delete(sha256);
  }

  /**
   * The books' PDFs as the entries read at the start left them: each at its last place where a file lies there, the
   * others looked for once the file index lists every file, each found without reading a file first, then the rest by
   * their hashes, one after the other since each search may read large files.
   */
  async placeAll(away: readonly DraftPdf[]): Promise<void> {
    const { vault } = this;
    if (!vault) return;
    for (const pdf of away) {
      if (this.deps.held(pdf.sha256) && pdf.vaultPath && vault.has(pdf.vaultPath)) this.at(pdf.sha256, { kind: 'vault', path: pdf.vaultPath });
    }
    this.deps.changed();
    await vault.ready();
    const files = vault.pdfs();
    const left = away.map((pdf) => pdf.sha256).filter((sha256) => this.deps.held(sha256) && !this.places.has(sha256) && !this.placeAtHand(sha256, files));
    for (const sha256 of left) this.places.set(sha256, { kind: 'looking' });
    this.deps.changed();
    for (const sha256 of left) {
      if (this.places.get(sha256)?.kind === 'looking') await this.locate(sha256);
    }
  }

  /** Where the book's PDF is, once known; a PDF not known yet is looked for. */
  whereIs(sha256: string, ticket: Ticket): Promise<BookPdf | null> {
    return this.lives.run(sha256, ticket, async (hold) => {
      const job = this.deps.sessions.forBook(sha256);
      if (job) return job.source.kind === 'vault' ? { kind: 'vault', path: job.source.path } : { kind: 'session' };
      if (!this.deps.held(sha256)) return null;
      const place = this.places.get(sha256);
      return place && place.kind !== 'looking' ? place : this.locateHeld(sha256, true, hold);
    }, () => null);
  }

  /** The book's PDF was not the one at its place: it is looked for again by its hash. */
  lookAgain(sha256: string, ticket: Ticket): Promise<BookPdf | null> {
    return this.lives.run(sha256, ticket, (hold) => (this.deps.held(sha256) ? this.locateHeld(sha256, false, hold) : Promise.resolve(null)), () => null);
  }

  /** The book's PDF, missing from the vault, was handed in from outside it: it is held from there in this session. */
  heldOutside(sha256: string): void {
    if (this.places.get(sha256)?.kind !== 'missing') return;
    this.places.set(sha256, { kind: 'session' });
    this.deps.changed();
  }

  /** The book's PDF lies at `path`; resolves whether the book took it (a book forgotten does not). */
  found(sha256: string, path: string, ticket: Ticket): Promise<boolean> {
    return this.lives.run(sha256, ticket, async (hold) => {
      if (!this.deps.held(sha256)) return false;
      await this.foundHeld(sha256, path, hold);
      return true;
    }, () => false);
  }

  /**
   * Looks for the book's PDF again once the vault changed under it: by its hash alone, since what lies at its last place
   * or bears its name and size now may be another PDF put there.
   */
  private locate(sha256: string): Promise<BookPdf> {
    const missing: BookPdf = { kind: 'missing' };
    return this.lives.run(sha256, this.lives.ticket(), (hold) => (this.deps.held(sha256) ? this.locateHeld(sha256, false, hold) : Promise.resolve(missing)), () => missing);
  }

  /** Places the book's PDF where it is found without reading a file; false where it is not. */
  private placeAtHand(sha256: string, files: readonly VaultPdf[]): boolean {
    const pdf = this.deps.books.entry(sha256)?.pdf;
    const { vault } = this;
    const path = pdf && vault ? pdfAtHand(pdf, files, (each) => vault.has(each)) : null;
    if (!path) return false;
    void this.found(sha256, path, this.lives.ticket());
    return true;
  }

  /**
   * Finds the book's PDF once the file index is whole: at hand where `atHand` (not where another PDF was found at its
   * place), else by its hash, while the book shows it looked for. Within the book's life.
   */
  private async locateHeld(sha256: string, atHand: boolean, hold: Hold): Promise<BookPdf> {
    const pdf = this.deps.books.entry(sha256)?.pdf;
    const { vault } = this;
    if (!pdf || !vault) return { kind: 'missing' };
    await hold(vault.ready());
    const files = vault.pdfs();
    const near = atHand ? pdfAtHand(pdf, files, (each) => vault.has(each)) : null;
    if (!near) {
      this.places.set(sha256, { kind: 'looking' });
      this.deps.changed();
    }
    const path = near ?? await hold(locatePdf(pdf, files, (each) => vault.read(each)));
    const place: BookPdf = path ? { kind: 'vault', path } : { kind: 'missing', ...(pdf.vaultPath ? { was: pdf.vaultPath } : {}) };
    this.at(sha256, place);
    if (path) await this.foundHeld(sha256, path, hold);
    this.deps.changed();
    return place;
  }

  /** The book's PDF lies at `path`: its entry remembers it, and so does the job holding the book, which writes the book's files and would write the old place over them. */
  private async foundHeld(sha256: string, path: string, hold: Hold): Promise<void> {
    this.at(sha256, { kind: 'vault', path });
    this.deps.changed();
    if (this.deps.books.entry(sha256)?.pdf.vaultPath === path) return;
    const job = this.deps.sessions.forBook(sha256);
    if (!job) {
      await hold(this.deps.books.moved(sha256, path));
      return;
    }
    const pdf = { ...job.pdf, vaultPath: path };
    job.reader.edit({ type: 'seen', pdf });
    workOf(job)?.book.edit({ type: 'seen', pdf });
    await hold(this.deps.books.seen(pdf));
  }

  /** The book's PDF is at `place`; one in the vault gets its cover drawn where it has none. */
  private at(sha256: string, place: BookPdf): void {
    this.places.set(sha256, place);
    const { vault } = this;
    if (place.kind !== 'vault' || !vault) return;
    this.deps.covers.make(sha256, async () => {
      const data = await vault.read(place.path);
      if (!data) throw new Error(`${place.path} is no longer in the vault.`);
      return this.deps.coverOf(sha256, data);
    });
  }

  /**
   * Where the book's PDF lies in the vault as far as the library knows: its place, else its entry's last one. A book a
   * job held from the start has no place until it is looked for, and its PDF is followed all the same.
   */
  private vaultPathOf(sha256: string): string | null {
    const place = this.places.get(sha256);
    if (place) return place.kind === 'vault' ? place.path : null;
    return this.deps.books.entry(sha256)?.pdf.vaultPath ?? null;
  }

  private pdfChanged(change: PdfChange): void {
    for (const sha256 of this.deps.books.getSnapshot().keys()) {
      const path = this.vaultPathOf(sha256);
      if (path === null || !this.deps.held(sha256)) continue;
      if (change.kind === 'moved' && path === change.from) void this.found(sha256, change.to, this.lives.ticket());
      else if (change.kind === 'removed' && path === change.path) void this.locate(sha256);
    }
    // A PDF added or moved may be the one a book lacks.
    if (change.kind === 'removed') return;
    for (const [sha256, place] of this.places) {
      if (place.kind === 'missing') void this.locate(sha256);
    }
  }
}
