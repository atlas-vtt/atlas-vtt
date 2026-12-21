import type { App } from 'obsidian';
import { viewOf } from '../plugin/bookViews';

/** Obsidian's device-local storage key: ordered keys of books left in the stash on this device, never synced. */
export const STASHED_BOOKS_KEY = 'atlas-books-stash';

/** Upper bound on persisted stashed entries so corrupt or runaway storage never balloons the stash. */
const MAX_STASHED = 50;

export type StashStorage = Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>;

function cleanKeys(values: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string' || value.trim() === '' || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out.length > MAX_STASHED ? out.slice(out.length - MAX_STASHED) : out;
}

/** Reads the device's ordered list of stashed book view keys (oldest stashed first, newest last). */
export function readStashedBooks(storage: StashStorage): string[] {
  const stored: unknown = storage.loadLocalStorage(STASHED_BOOKS_KEY);
  return Array.isArray(stored) ? cleanKeys(stored) : [];
}

/** Writes the device's ordered list of stashed book view keys. */
export function writeStashedBooks(storage: StashStorage, keys: readonly string[]): void {
  storage.saveLocalStorage(STASHED_BOOKS_KEY, cleanKeys(keys));
}

/** Records `key` as the most recently stashed book view. */
export function addStashedBook(keys: readonly string[], key: string): string[] {
  if (!key) return [...keys];
  return cleanKeys([...keys.filter((each) => each !== key), key]);
}

/** Removes one exact stashed book view key. */
export function removeStashedBook(keys: readonly string[], key: string): string[] {
  return keys.filter((each) => each !== key);
}

/** Removes every stashed view key belonging to book `sha256`. */
export function removeStashedBookAll(keys: readonly string[], sha256: string): string[] {
  return keys.filter((each) => viewOf(each).sha256 !== sha256);
}
