import { normalizePath, type App } from 'obsidian';
import { ATLAS_VTT_DIR } from '../services/assetPaths';
import { isRecord } from '../utils/guards';
import type { MoodIconId } from '../sound/soundTypes';
import { storedArtExtension } from '../services/assetImageFiles';
import { vaultBasePath } from '../platform/vaultBasePath';
import { newId } from '../utils/ids';
import { isResourceUrl, resourceUrlToVaultPath } from '../utils/pathUtils';
import { readMoodIcon, readMoodTone } from './moodLook';

/** The file naming each folder's picture and crest, under Atlas' own folder in the vault. */
export const MOOD_FOLDERS_FILE = `${ATLAS_VTT_DIR}/mood-folders.json`;

/** Where a cover picture taken from the computer is copied, so every device that syncs the vault sees it. */
export const MOOD_FOLDER_COVERS_DIR = `${ATLAS_VTT_DIR}/mood-folder-covers`;

export const MOOD_FOLDERS_FORMAT = 1;

const MAX_FILE_CHARS = 256 * 1024;
const MAX_COVER_CHARS = 2048;
const REMOTE_COVER = /^(?:https?:|data:|blob:)/i;

/** A folder's own picture and crest; unset fields fall back to the folder's name and default look. */
export interface MoodFolderLook {
  readonly cover?: string;
  readonly icon?: MoodIconId;
  readonly tone?: string;
}

/** Folder looks by `folderKey`; '' is the moods that name no folder. */
export type MoodFolderLooks = Readonly<Record<string, MoodFolderLook>>;

export const NO_FOLDER_LOOK: MoodFolderLook = Object.freeze({});

const cleanCover = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const cover = value.trim().slice(0, MAX_COVER_CHARS).trim();
  return cover === '' ? undefined : cover;
};

/** A folder look as a file or a hand may hold it: what cannot be read is left out. */
export function readMoodFolderLook(value: unknown): MoodFolderLook {
  if (!isRecord(value)) return {};
  const cover = cleanCover(value.cover);
  const icon = readMoodIcon(value.icon);
  const tone = readMoodTone(value.tone);
  return { ...(cover && { cover }), ...(icon && { icon }), ...(tone && { tone }) };
}

/** The looks the folder file holds, or none when it cannot be read. */
export function readMoodFolderLooks(text: string): MoodFolderLooks {
  if (text.length > MAX_FILE_CHARS) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !isRecord(parsed.folders)) return {};
    const looks: Record<string, MoodFolderLook> = {};
    for (const [key, value] of Object.entries(parsed.folders)) {
      if (key.length > 200) continue;
      const look = readMoodFolderLook(value);
      if (Object.keys(look).length > 0) looks[key] = look;
    }
    return looks;
  } catch {
    return {};
  }
}

export const moodFoldersFileText = (looks: MoodFolderLooks): string =>
  `${JSON.stringify({ format: MOOD_FOLDERS_FORMAT, folders: looks }, null, 2)}\n`;

/** A folder cover name as a path on disk inside the vault, or null where it names a file outside it. */
function diskPathInVault(app: App, path: string): string | null {
  const base = vaultBasePath(app.vault.adapter);
  if (!base) return null;
  const cleanBase = normalizePath(base).replace(/\/+$/, '');
  const cleanPath = normalizePath(path);
  if (cleanBase === '') return null;
  const caseInsensitive = /^[a-z]:\//i.test(cleanPath) || /^[a-z]:\//i.test(cleanBase);
  const from = caseInsensitive ? cleanPath.toLowerCase() : cleanPath;
  const prefix = caseInsensitive ? cleanBase.toLowerCase() : cleanBase;
  if (from !== prefix && !from.startsWith(`${prefix}/`)) return null;
  return cleanPath.slice(cleanBase.length).replace(/^\/+/, '');
}

function coverVaultPath(app: App, value: string): string | null {
  if (isResourceUrl(value)) {
    const fromUrl = resourceUrlToVaultPath(value, vaultBasePath(app.vault.adapter));
    return fromUrl === null ? null : normalizePath(fromUrl.replace(/^\/+/, ''));
  }
  const fromDisk = diskPathInVault(app, value);
  if (fromDisk !== null) return fromDisk;
  if (/^(?:\/|[a-z]:[\\/])/i.test(value)) {
    const relative = normalizePath(value.replace(/^\/+/, ''));
    return app.vault.getFileByPath(relative) ? relative : null;
  }
  return normalizePath(value);
}

/** The image a folder's cover names: a vault or disk path inside the vault, or an address as it was pasted. */
export function moodFolderCoverSrc(app: App, cover: string | undefined): string | null {
  if (cover === undefined) return null;
  const value = cover.trim();
  if (value === '') return null;
  if (REMOTE_COVER.test(value)) return value;
  const path = coverVaultPath(app, value);
  if (path === null || path === '') return null;
  const file = app.vault.getFileByPath(path);
  return file ? app.vault.getResourcePath(file) : null;
}

/** What a folder cover field stores: a vault path for a file in the vault, or an address as pasted. */
export function normalizeMoodFolderCover(app: App, cover: string): string {
  const value = cover.trim().slice(0, MAX_COVER_CHARS).trim();
  if (value === '') return '';
  if (REMOTE_COVER.test(value)) return value;
  return coverVaultPath(app, value) ?? value;
}

/** Copies a picture from the computer into the vault under a unique name and returns its path. */
export async function storeMoodFolderCover(app: App, file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const extension = storedArtExtension(bytes, file.name);
  if (!app.vault.getAbstractFileByPath(ATLAS_VTT_DIR)) await app.vault.createFolder(ATLAS_VTT_DIR);
  if (!app.vault.getAbstractFileByPath(MOOD_FOLDER_COVERS_DIR)) await app.vault.createFolder(MOOD_FOLDER_COVERS_DIR);
  let path = `${MOOD_FOLDER_COVERS_DIR}/${newId('folder')}.${extension}`;
  for (let n = 2; app.vault.getAbstractFileByPath(path); n++) path = `${MOOD_FOLDER_COVERS_DIR}/${newId('folder')}-${n}.${extension}`;
  await app.vault.createBinary(path, bytes);
  return path;
}
