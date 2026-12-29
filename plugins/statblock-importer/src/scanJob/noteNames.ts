/**
 * File names for statblock notes: a name made safe for every file system Obsidian runs on and for
 * links, and a free name where one is taken. Pure.
 */

/** Characters no file name may hold on some system, and those that break a link to the note. */
const UNSAFE = /[\\/:*?"<>|#^`[\]\p{Zl}\p{Zp}\p{Cc}\p{Cs}]|%%/gu;
/** Format characters, unseen, some of which turn the letters after them around; the joiners some scripts and emoji are written with stay, and an emoji's tags. */
const UNSEEN = /(?!\u200c|\u200d|[\u{e0020}-\u{e007f}])\p{Cf}/gu;
/** Windows keeps these for devices, whatever follows a dot. */
const DEVICE = /^(con|prn|aux|nul|com[\d\u00b9\u00b2\u00b3]|lpt[\d\u00b9\u00b2\u00b3]|conin\$|conout\$)(?=\s*(?:\.|$))/i;
/** The longest name a file the importer or Atlas writes for it is named by. */
export const MAX_NAME_LENGTH = 120;
/** Of the 255 bytes a file system holds of a name, those left beside a number and an extension. */
const MAX_NAME_BYTES = 230;

const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const utf8 = new TextEncoder();

/** The start of `name` that fits a file system, no letter or emoji of it cut in two. */
function cut(name: string): string {
  let kept = '';
  let bytes = 0;
  for (const { segment } of letters.segment(name)) {
    bytes += utf8.encode(segment).length;
    if (bytes > MAX_NAME_BYTES || kept.length + segment.length > MAX_NAME_LENGTH) break;
    kept += segment;
  }
  return kept;
}

/** `name` as a file name without its extension; `fallback` where nothing of it is left. */
export function safeNoteName(name: string, fallback: string): string {
  const shown = name.normalize('NFC').replace(UNSEEN, '').replace(UNSAFE, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+/, '');
  return cut(shown).replace(/[.\s]+$/, '').replace(DEVICE, '$1_') || fallback;
}

/** What two names share that Windows or macOS takes for one: the letters, whatever their case and however an accent is written. */
export const nameKey = (name: string): string => name.normalize('NFC').toUpperCase().toLowerCase();

/**
 * `name`, or the first of "name 2", "name 3", … that `taken` does not hold, and takes it. Names
 * are compared as the file systems of Windows and macOS do (`nameKey`).
 */
export function freeName(name: string, taken: Set<string>): string {
  let free = name;
  for (let count = 2; taken.has(nameKey(free)); count++) free = `${name} ${count}`;
  taken.add(nameKey(free));
  return free;
}

/** A file's name without its last extension: "Bestiary.pdf" → "Bestiary". */
export function withoutExtension(fileName: string): string {
  return fileName.replace(/\.[^./\\]+$/, '');
}

/** A folder's path as the vault names it: forward slashes, none at its ends, and no step up or to itself; empty for the vault's root. */
export function folderPath(folder: string): string {
  return folder.split(/[\\/]+/).map((part) => part.trim()).filter((part) => part !== '' && part !== '.' && part !== '..').join('/');
}

/** The path of `file` (with its extension) in `folder`. */
export function pathIn(folder: string, file: string): string {
  const parent = folderPath(folder);
  return parent ? `${parent}/${file}` : file;
}
