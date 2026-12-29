import { nodeBuiltin } from '../source/nodeBuiltin';
import type { App, TFile } from 'obsidian';
import type { BookSession } from '../book/BookSession';
import type { BookSessions } from '../book/BookSessions';
import type { BookLibrary } from '../library/BookLibrary';
import type { BookPdf } from '../library/libraryModel';
import type { PdfFileInput } from '../worker/protocol';
import { diskPathOf } from '../library/vaultDisk';

/** Resolves a vault PDF to its desktop path for range-based reading, falling back to `readBinary`. */
export function vaultPdfInput(app: App, file: TFile): Promise<PdfFileInput> {
  const path = diskPathOf(app, file.path);
  return path && nodeBuiltin('fs') ? Promise.resolve({ kind: 'path', path }) : app.vault.readBinary(file);
}

/** Reads a book's PDF, and learns which book it reads once the opening tells (`of`). */
export interface PdfReader {
  readonly read: () => Promise<PdfFileInput | null>;
  readonly of: (sha256: string) => void;
}

/**
 * Where a book's PDF is read from and which book a vault file is, both asked of the one place that knows where a book's
 * PDF lies now, the library's place for it: its file in the vault there, else a file the user handed in from outside
 * the vault for it in this session. A book's job reads its PDF again through this once its worker was let go, so it
 * follows the PDF wherever it moved, and a file put where another book's PDF lay is no longer taken for that book.
 */
export class PdfSources {
  private readonly handedIn = new Map<string, File>();

  constructor(private readonly app: App, private readonly library: Pick<BookLibrary, 'getSnapshot' | 'heldOutside'>, private readonly sessions: Pick<BookSessions, 'forBook' | 'lives'>) {}

  /** A reader of a PDF that `first` reads until the opening tells which book it is; from then on, of that book's PDF where it lies now. */
  reader(first: () => Promise<PdfFileInput | null>): PdfReader {
    let book: string | null = null;
    return {
      read: () => (book === null ? first() : this.bookInput(book, first)),
      of: (sha256) => {
        book = sha256;
      },
    };
  }

  /** The vault file where the library places the book's PDF now; none where it is not in the vault. */
  vaultFileOf(sha256: string): TFile | null {
    const pdf = this.library.getSnapshot().books.find((each) => each.sha256 === sha256)?.pdf;
    return pdf?.kind === 'vault' ? this.app.vault.getFileByPath(pdf.path) : null;
  }

  /** The job of the book whose PDF the library places at `path` now; none where a book's PDF only lay there before. */
  heldAt(path: string): BookSession | null {
    const book = this.library.getSnapshot().books.find((each) => each.pdf.kind === 'vault' && each.pdf.path === path);
    return book && !this.sessions.lives.isForgetting(book.sha256) ? this.sessions.forBook(book.sha256) : null;
  }

  /**
   * The user handed in the book's PDF from outside the vault: while the vault has none, its job reads that one. It is
   * kept for the session, a forgotten book's too: a file of the book's hash is its PDF whenever the book comes back.
   */
  handed(sha256: string, file: File): void {
    this.handedIn.set(sha256, file);
    this.library.heldOutside(sha256);
  }

  private bookInput(sha256: string, first: () => Promise<PdfFileInput | null>): Promise<PdfFileInput | null> {
    const pdf: BookPdf | undefined = this.library.getSnapshot().books.find((each) => each.sha256 === sha256)?.pdf;
    if (pdf?.kind === 'vault') {
      const file = this.app.vault.getFileByPath(pdf.path);
      return file ? vaultPdfInput(this.app, file) : Promise.resolve(null);
    }
    const handed = this.handedIn.get(sha256);
    if (handed) return Promise.resolve(handed);
    return pdf?.kind === 'missing' ? Promise.resolve(null) : first();
  }
}
