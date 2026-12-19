import { TFile, TFolder, type App, type TAbstractFile } from 'obsidian';
import type { FileStamp } from './knownPdfs';
import { vaultFileSha256 } from './vaultDisk';

/** What the folder watch needs of the vault: the PDFs of one folder, a PDF as it is now, and word of every change. */
export interface WatchVault {
  /** The PDFs at and below `folder`, walked from that folder alone; none where there is no such folder. */
  pdfsIn(folder: string): readonly FileStamp[];
  /** The PDF at `path` as the vault sees it now; `null` where there is none. */
  stamp(path: string): FileStamp | null;
  /** The SHA-256 of the file at `path`; `null` where it cannot be read. */
  sha256(path: string): Promise<string | null>;
  /** Calls `listener` on each change of a PDF or a folder, once the vault is loaded; the function handed back stops it. */
  onChange(listener: (change: WatchChange) => void): () => void;
}

export type WatchChange =
  /** A PDF made or written to. */
  | { readonly kind: 'written'; readonly path: string }
  | { readonly kind: 'moved'; readonly from: string; readonly to: string; readonly folder: boolean }
  | { readonly kind: 'removed'; readonly path: string };

function isPdf(file: TAbstractFile | null): file is TFile {
  return file instanceof TFile && file.extension.toLowerCase() === 'pdf';
}

function stampOf(file: TFile): FileStamp {
  return { path: file.path, size: file.stat.size, mtime: file.stat.mtime };
}

export function obsidianWatchVault(app: App): WatchVault {
  return {
    pdfsIn: (path) => {
      const folder = app.vault.getFolderByPath(path);
      const found: FileStamp[] = [];
      const walk = (each: TAbstractFile): void => {
        if (each instanceof TFolder) each.children.forEach(walk);
        else if (isPdf(each)) found.push(stampOf(each));
      };
      if (folder) walk(folder);
      return found;
    },
    stamp: (path) => {
      const file = app.vault.getAbstractFileByPath(path);
      return isPdf(file) ? stampOf(file) : null;
    },
    sha256: (path) => vaultFileSha256(app, path),
    onChange: (listener) => {
      // Obsidian tells of every file as made while it loads the vault: those are no changes.
      const tell = (change: WatchChange): void => {
        if (app.workspace.layoutReady) listener(change);
      };
      const written = (file: TAbstractFile): void => {
        if (isPdf(file)) tell({ kind: 'written', path: file.path });
      };
      const refs = [
        app.vault.on('create', written),
        app.vault.on('modify', written),
        app.vault.on('rename', (file, from) => {
          if (file instanceof TFolder || isPdf(file)) tell({ kind: 'moved', from, to: file.path, folder: file instanceof TFolder });
        }),
        app.vault.on('delete', (file) => {
          if (file instanceof TFolder || isPdf(file)) tell({ kind: 'removed', path: file.path });
        }),
      ];
      return () => refs.forEach((ref) => app.vault.offref(ref));
    },
  };
}
