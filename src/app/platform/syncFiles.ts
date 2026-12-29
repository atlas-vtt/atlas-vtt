import { FileSystemAdapter, type DataAdapter } from 'obsidian';
import { nodeModuleOf } from '../soundLibrary/nodeFiles';

interface NodeSyncFs {
  writeFileSync(path: string, text: string, encoding: 'utf8'): void;
  mkdirSync(path: string, options: { recursive: true }): unknown;
  unlinkSync(path: string): void;
}

/** Small files of the vault written and removed without waiting, by their vault paths. */
export interface SyncFiles {
  /** Writes the file, and its folder where there is none. */
  write(path: string, text: string): void;
  /** Removes the file; one that is not there, or cannot be removed, is left. */
  remove(path: string): void;
}

/** The vault's files on the desktop app; null anywhere else, where nothing is written without waiting. */
export function syncFilesOf(adapter: DataAdapter): SyncFiles | null {
  if (!(adapter instanceof FileSystemAdapter)) return null;
  const fs = nodeModuleOf<NodeSyncFs>(window, 'fs');
  if (!fs) return null;
  return {
    write: (path, text) => {
      const full = adapter.getFullPath(path);
      try {
        fs.writeFileSync(full, text, 'utf8');
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
        fs.mkdirSync(adapter.getFullPath(path.slice(0, path.lastIndexOf('/'))), { recursive: true });
        fs.writeFileSync(full, text, 'utf8');
      }
    },
    remove: (path) => {
      try {
        fs.unlinkSync(adapter.getFullPath(path));
      } catch { /* Gone already, or in use: a copy left behind is dealt with at the next start. */ }
    },
  };
}
