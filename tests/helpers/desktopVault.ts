import { FileSystemAdapter, Platform } from 'obsidian';
import { vi } from 'vitest';
import type { InMemoryApp } from '../mocks/inMemoryVault';

const vaults: InMemoryApp[] = [];

/** What Node's `fs` does to the vault a full path names: `<index>:<vault path>`. */
const fs = {
  writeFileSync: vi.fn((full: string, text: string): void => {
    fileOf(full, (vault, path) => {
      vault.files.set(path, text);
      vault.folders.add(path.slice(0, path.lastIndexOf('/')));
    });
  }),
  mkdirSync: vi.fn((): void => undefined),
  statfsSync: vi.fn(() => ({ bavail: 1e9, bsize: 4096, files: 0, ffree: 0 })),
  unlinkSync: vi.fn((full: string): void => {
    fileOf(full, (vault, path) => { if (!vault.files.delete(path)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); });
  }),
};

function fileOf(full: string, act: (vault: InMemoryApp, path: string) => void): void {
  const colon = full.indexOf(':');
  act(vaults[Number(full.slice(0, colon))]!, full.slice(colon + 1));
}

/** Gives an in-memory vault what the desktop app has: files written without waiting (`syncFilesOf`). Undone by `vi.unstubAllGlobals`. */
export function onDesktop(vault: InMemoryApp): InMemoryApp {
  const index = vaults.push(vault) - 1;
  const { adapter } = vault.app.vault;
  Object.setPrototypeOf(adapter, FileSystemAdapter.prototype);
  Object.assign(adapter, { getBasePath: () => 'disk', getFullPath: (path: string) => `${index}:${path}` });
  Platform.isDesktopApp = true;
  vi.stubGlobal('window', Object.assign(Object.create(globalThis) as object, { require: (name: string) => (name === 'fs' ? fs : null) }));
  return vault;
}

export { fs as desktopFs };
