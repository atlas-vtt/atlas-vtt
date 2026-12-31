import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { sameStamp, type FileStamp } from './knownPdfs';

/**
 * The vault folders whose PDFs are added as books, as the settings keep them, and what of the vault the watch passes
 * over. Pure.
 */

/** A vault folder whose PDFs, its subfolders' included, are added as books. */
export interface WatchedFolder {
  readonly path: string;
  /** The Atlas collection its books go to; `null` for Atlas's default collection. */
  readonly collectionId: string | null;
}

/** A file the watch adds no more while it is unchanged: as it was then, and its hash where known (a forgotten book's). */
export interface PassedOver extends FileStamp {
  readonly sha256?: string;
  readonly unopened?: true;
}

/**
 * What the watch knows besides the folders: files of a watched folder it adds no more while they are unchanged, a
 * book's PDF the user forgot, a PDF that could not be opened.
 */
export interface FolderWatchData {
  readonly folders: readonly WatchedFolder[];
  readonly passedOver: readonly PassedOver[];
}

export const NO_WATCH: FolderWatchData = { folders: [], passedOver: [] };

/** Whether `path` is `folder` or lies below it. */
export function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/** The watched folder `path` lies in, the deepest where they nest; `null` for none. */
export function folderOf(folders: readonly WatchedFolder[], path: string): WatchedFolder | null {
  return folders.filter((folder) => isWithin(path, folder.path)).sort((a, b) => b.path.length - a.path.length)[0] ?? null;
}

/** `path` as it is once what lay at `from` lies at `to`: a file or folder moved, or one inside a folder moved. */
export function movedPath(path: string, from: string, to: string): string {
  return isWithin(path, from) ? `${to}${path.slice(from.length)}` : path;
}

/** The watch once `from` moved to `to`: a watched folder, or one inside it, and what it passed over follow. */
export function followMove(data: FolderWatchData, from: string, to: string): FolderWatchData {
  if (!data.folders.some((folder) => isWithin(folder.path, from)) && !data.passedOver.some((stamp) => isWithin(stamp.path, from))) return data;
  return {
    folders: data.folders.map((folder) => ({ ...folder, path: movedPath(folder.path, from, to) })),
    passedOver: data.passedOver.map((stamp) => ({ ...stamp, path: movedPath(stamp.path, from, to) })),
  };
}

/** Whether the file as it is now was passed over, unchanged since by its stamp. */
export function isPassedOver(data: FolderWatchData, stamp: FileStamp): boolean {
  return data.passedOver.some((each) => sameStamp(each, stamp));
}

/**
 * What was passed over at the file's path that the file may still be though it was written to since: of its size, with
 * a hash to tell by its content. `null` where nothing such was.
 */
export function passedOverAlike(data: FolderWatchData, stamp: FileStamp): (PassedOver & { readonly sha256: string }) | null {
  const was = data.passedOver.find((each) => each.path === stamp.path && each.size === stamp.size);
  return was?.sha256 === undefined ? null : { ...was, sha256: was.sha256 };
}

const SHA256 = /^[0-9a-f]{64}$/;

function stampOf(value: unknown): PassedOver | null {
  if (!isPlainRecord(value) || typeof value.path !== 'string' || typeof value.size !== 'number' || typeof value.mtime !== 'number') return null;
  const { path, size, mtime, sha256 } = value;
  if (typeof sha256 === 'string' && SHA256.test(sha256)) return { path, size, mtime, sha256 };
  // Older failures include good PDFs the installer could not read. Retry them once, keeping the user's hashed exclusions.
  return value.unopened === true ? { path, size, mtime, unopened: true } : null;
}

function folderOfValue(value: unknown): WatchedFolder | null {
  if (!isPlainRecord(value) || typeof value.path !== 'string' || value.path === '') return null;
  const { collectionId } = value;
  return { path: value.path, collectionId: typeof collectionId === 'string' && collectionId !== '' ? collectionId : null };
}

/** The watch as the data file keeps it, read as untrusted data: what is none is passed over. */
export function parseWatch(raw: unknown): FolderWatchData {
  if (!isPlainRecord(raw)) return NO_WATCH;
  const folders = Array.isArray(raw.folders) ? raw.folders.flatMap((each: unknown) => folderOfValue(each) ?? []) : [];
  const passedOver = Array.isArray(raw.passedOver) ? raw.passedOver.flatMap((each: unknown) => stampOf(each) ?? []) : [];
  return { folders: folders.filter((folder, index) => folders.findIndex((each) => each.path === folder.path) === index), passedOver };
}
