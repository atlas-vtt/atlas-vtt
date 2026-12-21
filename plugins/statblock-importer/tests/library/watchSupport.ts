import { vi } from 'vitest';
import type { FileStamp } from '../../src/library/knownPdfs';
import { isWithin } from '../../src/library/watchedFolders';
import type { WatchChange, WatchVault } from '../../src/library/watchVault';
import { ImporterSettings } from '../../src/plugin/importerSettings';

/** A vault's files in memory for the folder watch, changed by the test as Obsidian would tell of it. */
export interface WatchVaultStandIn extends WatchVault {
  /** How often a folder was walked. */
  readonly walks: string[];
  /** A file written, of `content` (what its hash stands for here; a new one for none). */
  readonly put: (path: string, size?: number, content?: string) => void;
  /** More bytes of a file being copied, with Obsidian's word of it where `told`. */
  readonly grow: (path: string, told?: boolean) => void;
  /** A file written to with its content as it was (`touch`, a sync tool, a backup), or with other bytes of the same size. */
  readonly touch: (path: string, rewritten?: boolean) => void;
  /** What a file holds now, which its hash stands for. */
  readonly contentOf: (path: string) => string | null;
  readonly move: (from: string, to: string, folder?: boolean) => void;
  readonly remove: (path: string) => void;
}

export function watchVaultStandIn(paths: readonly string[] = [], contents: Readonly<Record<string, string>> = {}): WatchVaultStandIn {
  const files = new Map<string, FileStamp>(paths.map((path) => [path, { path, size: 100, mtime: 1 }]));
  const held = new Map<string, string>(paths.map((path) => [path, contents[path] ?? `${path}@1`]));
  const listeners = new Set<(change: WatchChange) => void>();
  const walks: string[] = [];
  let clock = 1;
  const tell = (change: WatchChange): void => listeners.forEach((listener) => listener(change));
  const write = (path: string, size: number, content: string | null = `${path}@${clock + 1}`): void => {
    clock += 1;
    files.set(path, { path, size, mtime: clock });
    if (content !== null) held.set(path, content);
  };
  return {
    walks,
    pdfsIn: (folder) => {
      walks.push(folder);
      return [...files.values()].filter((stamp) => isWithin(stamp.path, folder) && stamp.path.endsWith('.pdf'));
    },
    stamp: (path) => files.get(path) ?? null,
    sha256: (path) => Promise.resolve(held.get(path) ?? null),
    contentOf: (path) => held.get(path) ?? null,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    put: (path, size = 100, content) => {
      write(path, size, content);
      tell({ kind: 'written', path });
    },
    touch: (path, rewritten = false) => {
      write(path, files.get(path)?.size ?? 0, rewritten ? undefined : null);
      tell({ kind: 'written', path });
    },
    grow: (path, told = true) => {
      write(path, (files.get(path)?.size ?? 0) + 100);
      if (told) tell({ kind: 'written', path });
    },
    move: (from, to, folder = false) => {
      for (const [path, stamp] of [...files]) {
        if (!isWithin(path, from)) continue;
        files.delete(path);
        const moved = `${to}${path.slice(from.length)}`;
        files.set(moved, { ...stamp, path: moved });
        held.set(moved, held.get(path) ?? '');
        held.delete(path);
      }
      tell({ kind: 'moved', from, to, folder });
    },
    remove: (path) => {
      files.delete(path);
      held.delete(path);
      tell({ kind: 'removed', path });
    },
  };
}

/** The importer's settings over a data file in memory, which they were read from. */
export async function settingsWith(data: unknown = {}): Promise<ImporterSettings> {
  const settings = new ImporterSettings({ loadData: () => Promise.resolve(data), saveData: vi.fn(async () => undefined) });
  await settings.load();
  return settings;
}
