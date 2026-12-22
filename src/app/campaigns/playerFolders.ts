import { normalizePath } from 'obsidian';
import { ATLAS_VTT_DIR } from '../services/assetPaths';
import { isWithin } from '../services/recordFiles/recordLayout';
import { movedFolderPathOf } from '../services/renamedPaths';

/** The most folders a campaign opens to its players. */
export const MAX_PLAYER_FOLDERS = 50;

/** A vault folder as a campaign keeps it, or null for what names none. The vault itself is none: a slip in the file must not open everything. */
function playerFolder(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const folder = normalizePath(value.trim()).replace(/^\/+|\/+$/g, '');
  return folder === '' || folder.split('/').some((part) => part === '' || part.startsWith('.')) ? null : folder;
}

/** The folders a campaign's file says its players may open notes of, each once; what cannot be read opens nothing. */
export function readPlayerFolders(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap((entry: unknown) => playerFolder(entry) ?? []))].slice(0, MAX_PLAYER_FOLDERS);
}

/** Whether a note lies in one of the folders, at any depth. */
export const liesIn = (path: string, folders: readonly string[]): boolean => folders.some((folder) => path !== folder && isWithin(path, folder));

/** A campaign's folders with one more; without those that lie in it, which it opens too. As they were where it holds the most already. */
export function withPlayerFolder(folders: readonly string[], added: string): readonly string[] {
  const folder = playerFolder(added);
  if (folder === null || folders.some((held) => isWithin(folder, held))) return folders;
  const apart = folders.filter((held) => !isWithin(held, folder));
  return apart.length >= MAX_PLAYER_FOLDERS ? folders : [...apart, folder].sort((a, b) => a.localeCompare(b));
}

/** The folders of a vault a campaign may still open, Atlas's own last: none hidden, and none that is open already. */
export function offeredPlayerFolders(vault: readonly string[], folders: readonly string[]): readonly string[] {
  return vault.filter((path) => playerFolder(path) !== null && !folders.some((folder) => isWithin(path, folder))).sort((a, b) => Number(isWithin(a, ATLAS_VTT_DIR)) - Number(isWithin(b, ATLAS_VTT_DIR)) || a.localeCompare(b));
}

/** The folders once one of them, or one they lie in, went from one place to another, each once and none that lies in another; one that went where no campaign opens it is out. Null where none did. */
export function movedPlayerFolders(folders: readonly string[], from: string, to: string): readonly string[] | null {
  const moved = movedFolderPathOf([{ from, to }]);
  if (!folders.some((folder) => moved(folder) !== null)) return null;
  return folders.map((folder) => moved(folder) ?? folder).reduce<readonly string[]>(withPlayerFolder, []);
}
