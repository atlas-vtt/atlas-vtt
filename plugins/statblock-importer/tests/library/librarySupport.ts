import { BookLives } from '../../src/book/BookLives';
import type { LibraryVault, PdfChange } from '../../src/library/libraryVault';
import type { BookSession } from '../../src/book/BookSession';
import type { BookSessions } from '../../src/book/BookSessions';

/** Stand-ins for the library's tests: PDFs in memory, and the jobs of a session. */

export const DIR = '.obsidian/plugins/atlas-statblock-importer';
export const ORPHAN = 'e'.repeat(64);

export function bytes(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  const data = new ArrayBuffer(encoded.length);
  new Uint8Array(data).set(encoded);
  return data;
}

export interface PdfVault extends LibraryVault {
  /** Renames a PDF as Obsidian would, and says so. */
  readonly move: (from: string, to: string) => void;
  /** A PDF created in the vault, and said so. */
  readonly add: (path: string, text: string) => void;
  /** A PDF deleted from the vault, and said so. */
  readonly remove: (path: string) => void;
  /** Obsidian's file index of a vault opened for the first time fills: every PDF is listed, none is said to be added, and the index is ready. */
  readonly fill: () => void;
}

/**
 * A vault of PDFs in memory. `filling` is a vault Obsidian opens for the first time: its file index lists none of the
 * PDFs until `fill`.
 */
export function pdfVault(pdfs: Record<string, string>, { filling = false } = {}): PdfVault {
  const held = new Map(filling ? [] : Object.entries(pdfs));
  const listeners = new Set<(change: PdfChange) => void>();
  let ready = (): void => undefined;
  const indexed = new Promise<void>((resolve) => {
    ready = resolve;
  });
  if (!filling) ready();
  const tell = (change: PdfChange): void => {
    for (const listener of listeners) listener(change);
  };
  return {
    pdfs: () => [...held].map(([path, text]) => ({ path, name: path.slice(path.lastIndexOf('/') + 1), size: text.length })),
    has: (path) => held.has(path),
    read: async (path) => (held.has(path) ? bytes(held.get(path) ?? '') : null),
    ready: () => indexed,
    onPdfChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    move: (from, to) => {
      held.set(to, held.get(from) ?? '');
      held.delete(from);
      tell({ kind: 'moved', from, to });
    },
    add: (path, text) => {
      held.set(path, text);
      tell({ kind: 'written', path });
    },
    remove: (path) => {
      held.delete(path);
      tell({ kind: 'removed', path });
    },
    fill: () => {
      for (const [path, text] of Object.entries(pdfs)) held.set(path, text);
      ready();
    },
  };
}

/** The jobs of a session: `jobs` as given, none by default. */
export function noJobs(jobs: readonly BookSession[] = []): BookSessions {
  return { lives: new BookLives(), subscribe: () => () => undefined, all: () => jobs, forBook: (sha256: string) => jobs.find((job) => job.sha256 === sha256) ?? null, discard: () => Promise.resolve(), forget: () => Promise.resolve() } as unknown as BookSessions;
}
