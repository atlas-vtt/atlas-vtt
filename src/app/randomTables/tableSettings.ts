/**
 * The random tables a collection's settings name, which arrive unchecked: read
 * only through `readRandomTables`, written through `withRandomTable` and its
 * siblings, which keep every entry they do not change as it was, fields of a
 * newer Atlas included.
 */

import type { CollectionSettings } from '../types/collectionSettingsTypes';
import type { RandomTableKind, RandomTableSource } from '../types/randomTableTypes';
import { isRecord } from '../utils/guards';
import { findNoteTables, tableSourceId } from './tableLookup';
import { TABLE_LIMITS, type NoteTables } from './tableModel';

type TableSettings = Pick<CollectionSettings, 'randomTables'>;

const KINDS: readonly RandomTableKind[] = ['text', 'items', 'generator'];
/** Fields this Atlas reads; any other field of an entry belongs to a newer one and is kept. */
const KNOWN_FIELDS = new Set(['path', 'table', 'index', 'kind', 'label', 'hiddenColumns', 'noRepeats', 'saveFolder']);
/** Longest name the GM may give a table, as long as a heading is read. */
export const MAX_TABLE_LABEL = 200;
const MAX_HIDDEN_COLUMNS = TABLE_LIMITS.columns;
/** Longest save folder read: a vault path, not a text. */
const MAX_FOLDER_LENGTH = 500;

function isKind(value: unknown): value is RandomTableKind {
  return KINDS.some((kind) => kind === value);
}

function readSource(value: unknown): RandomTableSource | null {
  if (!isRecord(value)) return null;
  const { path, table, index, kind, label, hiddenColumns, noRepeats, saveFolder } = value;
  if (typeof path !== 'string' || !path.trim() || !isKind(kind)) return null;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= TABLE_LIMITS.tables) return null;
  const hidden = Array.isArray(hiddenColumns)
    ? [...new Set(hiddenColumns.filter((column): column is string => typeof column === 'string'))].slice(0, MAX_HIDDEN_COLUMNS)
    : [];
  return {
    path,
    ...(typeof table === 'string' && table.trim() && { table }),
    index,
    kind,
    ...(typeof label === 'string' && label.trim() && { label: label.trim().slice(0, MAX_TABLE_LABEL) }),
    ...(hidden.length > 0 && { hiddenColumns: hidden }),
    ...(noRepeats === true && { noRepeats: true }),
    ...(typeof saveFolder === 'string' && saveFolder.trim() && saveFolder.length <= MAX_FOLDER_LENGTH && { saveFolder: saveFolder.trim() }),
  };
}

/** The entries as stored, whatever they hold. */
function storedEntries(settings: TableSettings): unknown[] {
  const stored: unknown = settings.randomTables;
  return Array.isArray(stored) ? stored : [];
}

const sameTable = (entry: unknown, path: string, index: number): boolean =>
  isRecord(entry) && entry.path === path && entry.index === index;

/** The tables the collection rolls on; unusable entries are left out, and a table only once. */
export function readRandomTables(settings: TableSettings): RandomTableSource[] {
  const seen = new Set<string>();
  return storedEntries(settings).flatMap((entry) => {
    const source = readSource(entry);
    if (!source) return [];
    const key = `${source.path}#${source.index}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [source];
  });
}

/** `source` written over what the stored entry holds of this Atlas' fields, the entry's other fields kept. */
function merged(stored: unknown, source: RandomTableSource): RandomTableSource {
  const kept = isRecord(stored) ? Object.fromEntries(Object.entries(stored).filter(([key]) => !KNOWN_FIELDS.has(key))) : {};
  return { ...kept, ...source };
}

/**
 * The stored list with `source` in it: the entry for its note and table changed to it, else
 * added at the end. Every other entry stays as stored.
 */
export function withRandomTable(settings: TableSettings, source: RandomTableSource): RandomTableSource[] {
  const entries = storedEntries(settings);
  const at = entries.findIndex((entry) => sameTable(entry, source.path, source.index));
  const next = [...entries];
  if (at >= 0) next[at] = merged(entries[at], source);
  else next.push({ ...source });
  return next as RandomTableSource[];
}

/**
 * The stored list with the entry for this note and table changed by `change`, which is handed
 * the entry as stored now (not as some view last saw it); null when the list holds no such entry,
 * so a change never brings back a table removed meanwhile.
 */
export function withRandomTableChanged(
  settings: TableSettings, path: string, index: number, change: (source: RandomTableSource) => RandomTableSource,
): RandomTableSource[] | null {
  const current = readRandomTables(settings).find((source) => source.path === path && source.index === index);
  return current ? withRandomTable(settings, change(current)) : null;
}

/** The stored list without the entry for this note and table. */
export function withoutRandomTable(settings: TableSettings, path: string, index: number): RandomTableSource[] {
  return storedEntries(settings).filter((entry) => !sameTable(entry, path, index)) as RandomTableSource[];
}

/** The entry for this note and table as stored, every field kept, and its place in the list; null without one. */
export function storedRandomTable(settings: TableSettings, path: string, index: number): { entry: unknown; at: number } | null {
  const entries = storedEntries(settings);
  const at = entries.findIndex((entry) => sameTable(entry, path, index));
  return at < 0 ? null : { entry: entries[at], at };
}

/** The stored list with `entry` back at `at` (or the end), unless it holds that table again already. */
export function withRestoredRandomTable(settings: TableSettings, entry: unknown, at: number): RandomTableSource[] {
  const entries = storedEntries(settings);
  if (!isRecord(entry) || entries.some((stored) => sameTable(stored, String(entry.path), Number(entry.index)))) {
    return entries as RandomTableSource[];
  }
  const next = [...entries];
  next.splice(Math.min(at, next.length), 0, entry);
  return next as RandomTableSource[];
}

export interface ReindexedTables {
  randomTables: RandomTableSource[];
  /** Stored ids (`path#index`) that moved, from old id to new id. */
  movedIds: ReadonlyMap<string, string>;
}

/** Highest free table index past the note's tables so a missing entry never claims a later table. */
function freeIndex(used: ReadonlySet<number>, tableCount: number): number | null {
  for (let index = TABLE_LIMITS.tables - 1; index >= tableCount; index--) {
    if (!used.has(index)) return index;
  }
  return null;
}

/**
 * Updates stored entries of `path` to the indices where their tables now stand in `tables`,
 * keeping every other field (fields of a newer Atlas included). Missing entries keep their index
 * unless a moved table took it, in which case they move past the note's tables so `path#index`
 * stays unique. Returns null when every entry already sits at its place.
 */
export function reindexedNoteTables(settings: TableSettings, path: string, tables: NoteTables): ReindexedTables | null {
  if (tables.tooLarge) return null;
  const entries = storedEntries(settings);
  const seen = new Set<string>();
  const noteItems: { entryAt: number; source: RandomTableSource }[] = [];
  const reserved = new Set<number>();

  entries.forEach((entry, entryAt) => {
    const source = readSource(entry);
    if (source) {
      const key = tableSourceId(source);
      if (!seen.has(key)) {
        seen.add(key);
        if (source.path === path) noteItems.push({ entryAt, source });
        return;
      }
    }
    if (isRecord(entry) && entry.path === path && typeof entry.index === 'number') {
      reserved.add(entry.index);
    }
  });
  if (noteItems.length === 0) return null;

  const found = findNoteTables(noteItems.map((item) => item.source), { kind: 'read', tables });
  const assigned = new Map<number, number>();
  const used = new Set<number>(reserved);

  noteItems.forEach((item, i) => {
    const table = found[i]?.table;
    if (!table || used.has(table.index)) return;
    assigned.set(item.entryAt, table.index);
    used.add(table.index);
  });

  for (const item of noteItems) {
    if (assigned.has(item.entryAt)) continue;
    if (!used.has(item.source.index)) {
      assigned.set(item.entryAt, item.source.index);
      used.add(item.source.index);
      continue;
    }
    const free = freeIndex(used, tables.tables.length);
    if (free === null) return null;
    assigned.set(item.entryAt, free);
    used.add(free);
  }

  const movedIds = new Map<string, string>();
  let changed = false;
  const next = entries.map((entry, entryAt) => {
    const index = assigned.get(entryAt);
    if (index === undefined || !isRecord(entry) || entry.index === index) return entry;
    changed = true;
    movedIds.set(tableSourceId({ path, index: Number(entry.index) }), tableSourceId({ path, index }));
    return { ...entry, index };
  });
  return changed ? { randomTables: next as RandomTableSource[], movedIds } : null;
}

/**
 * The stored list with the entries of `path` updated to where their tables now stand in `tables`,
 * or null when every entry already sits at its place. Every other field of an entry stays.
 */
export function withReindexedNoteTables(settings: TableSettings, path: string, tables: NoteTables): RandomTableSource[] | null {
  return reindexedNoteTables(settings, path, tables)?.randomTables ?? null;
}

/**
 * The stored list with the notes `moved` gives a new path for following it, or null when it
 * names none of them. Every field of an entry stays.
 */
export function withMovedTableNotes(settings: TableSettings, moved: (path: string) => string | null): RandomTableSource[] | null {
  let changed = false;
  const next = storedEntries(settings).map((entry) => {
    if (!isRecord(entry) || typeof entry.path !== 'string') return entry;
    const to = moved(entry.path);
    if (to === null) return entry;
    changed = true;
    return { ...entry, path: to };
  });
  return changed ? next as RandomTableSource[] : null;
}

/** The notes the collection's tables are read from, each once. */
export function tableNotePaths(settings: TableSettings): string[] {
  return [...new Set(readRandomTables(settings).map((source) => source.path))];
}

/**
 * The stored list as a bundle carries or an import stores it: each entry's note at the path
 * `pathOf` gives it, its save folder at the folder `folderOf` gives it. An entry whose note
 * has no path there is left out, a save folder without one is removed (generated notes then go
 * where Obsidian puts new notes). Every other field of an entry stays.
 */
export function withPlacedTableNotes(
  settings: TableSettings, pathOf: (path: string) => string | undefined, folderOf: (folder: string) => string | undefined,
): RandomTableSource[] {
  return storedEntries(settings).flatMap((entry): RandomTableSource[] => {
    if (!isRecord(entry) || typeof entry.path !== 'string') return [];
    const path = pathOf(entry.path);
    if (path === undefined) return [];
    const { saveFolder, ...rest } = entry;
    const folder = typeof saveFolder === 'string' ? folderOf(saveFolder) : undefined;
    return [{ ...rest, path, ...(folder !== undefined && { saveFolder: folder }) } as RandomTableSource];
  });
}
