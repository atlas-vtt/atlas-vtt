import { getLocale } from '../i18n';
import type { Mood } from '../sound/soundTypes';

/** The longest folder name a mood holds, in characters. */
export const MOOD_FOLDER_MAX = 80;

/** A folder as written, trimmed and cut to fit; null where nothing is left. */
export function cleanFolder(text: string): string | null {
  const folder = text.trim().slice(0, MOOD_FOLDER_MAX).trim();
  return folder === '' ? null : folder;
}

/** What two folders are compared by: never the locale's, so every device groups the same names together. */
export const folderKey = (folder: string): string => folder.trim().toLowerCase();

/** The key of the folder a mood stands under; '' for no folder. */
export const moodFolderKey = (mood: Pick<Mood, 'folder'>): string => (mood.folder === undefined ? '' : folderKey(mood.folder));

const collator = new Intl.Collator(getLocale(), { numeric: true, sensitivity: 'base' });

/** A folder with the moods whose tile stands under it, in their order. */
export interface MoodFolder {
  readonly key: string;
  readonly name: string;
  readonly moods: readonly Mood[];
}

/** The moods split by folder, and the folders they name, each once by `folderKey`. */
export interface MoodFolderGroups {
  /** Whether any mood names a folder: the grid then shows headings, and moods without one under "No folder". */
  readonly folded: boolean;
  /** The moods that name no folder, in their order. */
  readonly loose: readonly Mood[];
  /** Every folder by name, each with its moods in their order. */
  readonly folders: readonly MoodFolder[];
}

/** The moods grouped by their folder: no-folder moods apart, every folder once. */
export function groupMoodsByFolder(moods: readonly Mood[]): MoodFolderGroups {
  const loose: Mood[] = [];
  const byKey = new Map<string, { name: string; moods: Mood[] }>();
  for (const mood of moods) {
    const folder = mood.folder === undefined ? null : cleanFolder(mood.folder);
    if (folder === null) {
      loose.push(mood);
      continue;
    }
    const key = folderKey(folder);
    const held = byKey.get(key);
    if (held) held.moods.push(mood);
    else byKey.set(key, { name: folder, moods: [mood] });
  }
  const folders = [...byKey.entries()]
    .map(([key, held]): MoodFolder => ({ key, name: held.name, moods: held.moods }))
    .sort((a, b) => collator.compare(a.name, b.name));
  return { folded: folders.length > 0, loose, folders };
}

/** Each mood's place within its own folder, from 1; the tenth is the key 0. */
export function moodNumbers(groups: MoodFolderGroups): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>();
  groups.loose.forEach((mood, index) => numbers.set(mood.id, index + 1));
  for (const folder of groups.folders) folder.moods.forEach((mood, index) => numbers.set(mood.id, index + 1));
  return numbers;
}
