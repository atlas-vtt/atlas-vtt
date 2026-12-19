import { TFile, type App } from 'obsidian';
import type { FileStamp } from './knownPdfs';
import type { VaultPdf } from './pdfLocator';

/** What the library needs of the vault: its PDFs, their bytes, and word when one is added, moved or removed. */
export interface LibraryVault {
  pdfs(): readonly VaultPdf[];
  has(path: string): boolean;
  read(path: string): Promise<ArrayBuffer | null>;
  /**
   * Resolves once the file index lists every file. Plugins load while Obsidian still fills it, which takes a while in a
   * vault opened for the first time, so `pdfs` and `has` before then miss files that are there.
   */
  ready(): Promise<void>;
  /** Calls `listener` whenever a PDF is made or written to, moved or removed; the function handed back stops it. */
  onPdfChange(listener: (change: PdfChange) => void): () => void;
}

export type PdfChange =
  /** A PDF made, or written to: put back over another PDF, it may be a missing book's again. */
  | { readonly kind: 'written'; readonly path: string }
  | { readonly kind: 'moved'; readonly from: string; readonly to: string }
  | { readonly kind: 'removed'; readonly path: string };

/** The vault file at `path` as Obsidian sees it now; `null` where there is none. */
export function fileStampOf(app: App, path: string): FileStamp | null {
  const file = app.vault.getFileByPath(path);
  return file ? { path, size: file.stat.size, mtime: file.stat.mtime } : null;
}

function isPdf(file: unknown): file is TFile {
  return file instanceof TFile && file.extension.toLowerCase() === 'pdf';
}

export function obsidianLibraryVault(app: App): LibraryVault {
  const fileAt = (path: string): TFile | null => {
    const file = app.vault.getAbstractFileByPath(path);
    return isPdf(file) ? file : null;
  };
  return {
    pdfs: () => app.vault.getFiles().filter(isPdf).map((file) => ({ path: file.path, name: file.name, size: file.stat.size })),
    has: (path) => fileAt(path) !== null,
    read: async (path) => {
      const file = fileAt(path);
      return file ? app.vault.readBinary(file) : null;
    },
    ready: () => new Promise((resolve) => app.workspace.onLayoutReady(resolve)),
    onPdfChange: (listener) => {
      // Obsidian tells of every file as created while it loads the vault: those are no changes.
      const tell = (file: unknown, change: PdfChange): void => {
        if (isPdf(file) && app.workspace.layoutReady) listener(change);
      };
      const refs = [
        app.vault.on('create', (file) => tell(file, { kind: 'written', path: file.path })),
        app.vault.on('modify', (file) => tell(file, { kind: 'written', path: file.path })),
        app.vault.on('rename', (file, from) => tell(file, { kind: 'moved', from, to: file.path })),
        app.vault.on('delete', (file) => tell(file, { kind: 'removed', path: file.path })),
      ];
      return () => refs.forEach((ref) => app.vault.offref(ref));
    },
  };
}
