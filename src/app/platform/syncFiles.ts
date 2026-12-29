import { FileSystemAdapter, type DataAdapter } from 'obsidian';
import { nodeModuleOf } from '../soundLibrary/nodeFiles';

interface NodeSyncFs {
  writeFileSync(path: string, text: string, encoding: 'utf8'): void;
  mkdirSync(path: string, options: { recursive: true }): unknown;
  unlinkSync(path: string): void;
  /** Missing where Obsidian's installer is an old one. */
  statfsSync?(path: string): { bavail: number; bsize: number; files: number; ffree: number };
}

/** What stays free on the disk for everything else. */
const SPARE_BYTES = 64 * 1024 * 1024;
const SPARE_FILES = 64;
/** The most bytes a character of a text takes on the disk. */
const BYTES_PER_CHARACTER = 3;

/** Small files of the vault written and removed without waiting, by their vault paths. */
export interface SyncFiles {
  /** Whether the disk has plenty of room for `text` twice; true where nobody can tell. */
  hasRoomBeside(text: string): boolean;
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
    hasRoomBeside: (text) => {
      try {
        const disk = fs.statfsSync?.(adapter.getBasePath());
        if (!disk) return true;
        // Some file systems count no files and answer 0 for both.
        const hasFiles = disk.files === 0 || disk.ffree > SPARE_FILES;
        return hasFiles && disk.bavail * disk.bsize > 2 * text.length * BYTES_PER_CHARACTER + SPARE_BYTES;
      } catch {
        return true;
      }
    },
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
