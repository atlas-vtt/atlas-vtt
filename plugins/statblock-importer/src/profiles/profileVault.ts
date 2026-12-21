import { normalizePath, TFile, type App } from 'obsidian';

/**
 * The vault as the profile store needs it: the `.atlasprofile` files anywhere in the vault (a
 * profile shared by hand may lie anywhere), and reading them. An interface, so the store is tested
 * without Obsidian.
 */

export const PROFILE_EXTENSION = 'atlasprofile';

export interface ProfileVault {
  /** Paths of every `.atlasprofile` file. */
  profilePaths(): string[];
  read(path: string): Promise<string>;
}

export function obsidianProfileVault(app: App): ProfileVault {
  const file = (path: string): TFile => {
    const found = app.vault.getAbstractFileByPath(normalizePath(path));
    if (!(found instanceof TFile)) throw new Error(`${path} is not a file of the vault.`);
    return found;
  };
  return {
    profilePaths: (): string[] => app.vault.getFiles().filter((entry) => entry.extension === PROFILE_EXTENSION).map((entry) => entry.path),
    read: (path: string): Promise<string> => app.vault.read(file(path)),
  };
}
