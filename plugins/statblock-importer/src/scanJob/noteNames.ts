/**
 * File names for statblock notes: a name made safe for every file system Obsidian runs on and for
 * links, and a free name where one is taken. Pure.
 */

/** Characters no file name may hold on some system, and those that break a link to the note. */
const UNSAFE = /[\\/:*?"<>|#^[\]]|\p{Cc}/gu;
/** The longest name a file the importer or Atlas writes for it is named by. */
export const MAX_NAME_LENGTH = 120;

/** `name` as a file name without its extension; `fallback` where nothing of it is left. */
export function safeNoteName(name: string, fallback: string): string {
  const safe = name.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, MAX_NAME_LENGTH).replace(/[. ]+$/, '');
  return safe || fallback;
}

/**
 * `name`, or the first of "name 2", "name 3", … that `taken` does not hold, and takes it. Names
 * are compared without case, as the file systems of Windows and macOS do.
 */
export function freeName(name: string, taken: Set<string>): string {
  let free = name;
  for (let count = 2; taken.has(free.toLowerCase()); count++) free = `${name} ${count}`;
  taken.add(free.toLowerCase());
  return free;
}

/** A file's name without its last extension: "Bestiary.pdf" → "Bestiary". */
export function withoutExtension(fileName: string): string {
  return fileName.replace(/\.[^./\\]+$/, '');
}

/** A folder's path as the vault names it: forward slashes, none at its ends; empty for the vault's root. */
export function folderPath(folder: string): string {
  return folder.split(/[\\/]+/).map((part) => part.trim()).filter((part) => part.length > 0).join('/');
}

/** The path of `file` (with its extension) in `folder`. */
export function pathIn(folder: string, file: string): string {
  const parent = folderPath(folder);
  return parent ? `${parent}/${file}` : file;
}
