import type { AtlasApi } from './atlasApi';

/** A collection as Atlas's `collections.list` names it. */
export interface CollectionSummary {
  readonly id: string;
  readonly name: string;
  readonly systemId: string | null;
  readonly statblockRoles: readonly { readonly id: string; readonly name: string; readonly templateId: string }[];
}

/** A collection as Atlas's asset index keeps it: its id is its folder's name, its uid stays when the folder is renamed. */
export interface HeldCollection extends CollectionSummary {
  readonly uid?: string;
}

/** Where Atlas's books are placed against: a collection by its id and its uid (Atlas's `PlacementContext`). */
export interface CollectionPlace {
  readonly id: string;
  readonly uid: string;
}

/** Atlas's asset index as the stand-in keeps it: its collections, none until it has been read. */
export interface StandInLibrary {
  /** The collections once the index is read; none before. */
  readonly collections: () => readonly CollectionSummary[];
  /** The default collection once the index is read; `null` before. */
  readonly defaultId: () => string | null;
  /** Reads the index where it is not read yet, as Atlas's asset service does on its first use; later calls wait for the same read. */
  readonly read: () => Promise<void>;
  /** The collections with their uids, as books are placed against them, once the index is read; none before. */
  readonly places: () => readonly CollectionPlace[];
  /** A collection made (the new collection dialog), after the others. */
  readonly add: (collection: CollectionSummary) => void;
  /** A collection deleted; the default collection is never deleted. */
  readonly remove: (id: string) => void;
  /** A collection's folder renamed: its id becomes `to`, its uid stays; false where none was renamed. */
  readonly rename: (id: string, to: string) => boolean;
}

/** The roles of a collection whose game system names none (Atlas's `GENERIC_STATBLOCK_ROLES`): never none. */
export const GENERIC_ROLES: CollectionSummary['statblockRoles'] = Object.freeze([
  Object.freeze({ id: 'creature', name: 'Creature', templateId: 'builtin:generic-creature' }),
  Object.freeze({ id: 'npc', name: 'NPC', templateId: 'builtin:generic-npc' }),
]);

const COLLECTIONS: readonly HeldCollection[] = Object.freeze([
  Object.freeze({ id: 'c1', name: 'Monsters', systemId: null, statblockRoles: GENERIC_ROLES }),
  Object.freeze({ id: 'c3', name: 'Witchwood', systemId: null, statblockRoles: GENERIC_ROLES }),
]);
const DEFAULT_COLLECTION = 'c1';

/** A later task, as a read of the vault answers. */
export const later = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/** Atlas's collections as its asset index keeps them on disk, which every Atlas loaded on the vault reads. */
export function standInCollections(): HeldCollection[] {
  return [...COLLECTIONS];
}

const summaryOf = ({ uid: _uid, ...summary }: HeldCollection): CollectionSummary => Object.freeze(summary);

/** Atlas's asset index, read on its first use: Atlas's `loadedCollections()` is empty until then. */
export function standInLibrary(held: HeldCollection[] = standInCollections()): StandInLibrary {
  let reading: Promise<void> | null = null;
  let read = false;
  return {
    collections: () => (read ? Object.freeze(held.map(summaryOf)) : []),
    defaultId: () => (read ? DEFAULT_COLLECTION : null),
    read: () => {
      reading ??= later().then(() => { read = true; });
      return reading;
    },
    places: () => (read ? held.map((collection) => ({ id: collection.id, uid: collection.uid ?? collection.id })) : []),
    add: (collection) => { held.push(Object.freeze({ ...collection })); },
    remove: (id) => {
      const at = held.findIndex((collection) => collection.id === id);
      if (id !== DEFAULT_COLLECTION && at >= 0) held.splice(at, 1);
    },
    rename: (id, to) => {
      const at = held.findIndex((collection) => collection.id === id);
      const before = held[at];
      if (!before || id === DEFAULT_COLLECTION || held.some((collection) => collection.id === to)) return false;
      held[at] = Object.freeze({ ...before, id: to, uid: before.uid ?? before.id });
      return true;
    },
  };
}

/** Atlas's shared assets folder, where it writes token art. */
const ASSETS = 'atlas-vtt/assets';

let stamp = 1765900000000;

/** A new file for art in Atlas's assets folder, named as Atlas names it (`uniqueStoredName`): `<name>_<ms>_<id>.<ext>`. */
function storedName(name: string, format: string): string {
  stamp += 1;
  return `${ASSETS}/${name.replace(/[^a-zA-Z0-9]/g, '_')}_${stamp}_${(stamp % 46656).toString(36)}.${format}`;
}

/** A token of Atlas's library. */
interface HeldToken {
  readonly id: string;
  readonly name: string;
  readonly collectionId: string;
  readonly imagePath: string;
  readonly statblockPath?: string;
  readonly tags: readonly string[];
}

/**
 * The tags a plugin hands, as Atlas registers them: each trimmed, an empty one left out, each once whatever its case;
 * `undefined` where it hands none. Throws for what is no list of texts.
 */
function tagsOf(call: string, value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((each) => typeof each === 'string')) throw new Error(`Atlas ${call}: tags is no list of texts.`);
  const kept: string[] = [];
  for (const tag of value.map((each: string) => each.trim())) if (tag && !kept.some((each) => each.toLowerCase() === tag.toLowerCase())) kept.push(tag);
  return kept;
}

/** The format of an image Atlas reads by its header (`headerOf`): PNG, JPEG, WebP, GIF or BMP; `null` for any other bytes. */
function imageFormat(image: unknown): string | null {
  if (Object.prototype.toString.call(image) !== '[object ArrayBuffer]') return null;
  const bytes = new Uint8Array(image as ArrayBuffer);
  const ascii = (at: number, length: number): string => String.fromCharCode(...bytes.slice(at, at + length));
  const view = new DataView(image as ArrayBuffer);
  if (bytes.length >= 24 && ascii(1, 3) === 'PNG' && view.getUint32(16) > 0 && view.getUint32(20) > 0) return 'png';
  if (bytes.length >= 4 && view.getUint16(0) === 0xffd8) return 'jpeg';
  if (bytes.length >= 25 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (bytes.length >= 10 && ascii(0, 4) === 'GIF8') return 'gif';
  if (bytes.length >= 26 && ascii(0, 2) === 'BM') return 'bmp';
  return null;
}

const nonEmpty = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** A path below the vault's root, or null where it could leave it (Atlas's `safeRelative`). */
function safeRelative(path: string): string | null {
  if (path.includes('\0') || path.includes('\\') || path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return null;
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..') ? path : null;
}

/** A note's vault path as Atlas reads it (`readStatblockPath`): normalised as Obsidian's `normalizePath`, inside the vault, ending in `.md` after a name. */
function statblockPathOf(call: string, value: unknown): string {
  const normal = typeof value === 'string' ? value.replace(/[\\/]+/g, '/').replace(/^\/+|\/+$/g, '').normalize('NFC') || '/' : null;
  const path = normal === null ? null : safeRelative(normal);
  const fileName = path?.slice(path.lastIndexOf('/') + 1).toLowerCase() ?? '';
  if (path === null || !fileName.endsWith('.md') || fileName === '.md') throw new Error(`Atlas ${call}: statblockPath names no note.`);
  return path;
}

/** Checks the art as Atlas does, which converts every picture it takes to WebP (`convertTokenArt`). */
function formatOf(call: string, image: unknown): string {
  if (Object.prototype.toString.call(image) !== '[object ArrayBuffer]') throw new Error(`Atlas ${call}: image is no ArrayBuffer.`);
  if (!imageFormat(image)) throw new Error(`Atlas ${call}: image is no PNG, JPEG, WebP, GIF or BMP.`);
  return 'webp';
}

/**
 * Atlas's `libraryTokens` as `src/app/api/apiTokens.ts` has them: each call reads the asset index first and checks what
 * it is handed as Atlas does. Art goes to a new file in Atlas's assets folder; new art for a token whose art lies there
 * is written over it (another format renames the file to its extension), while a token whose art is the user's own
 * picture elsewhere gets a new file. Writes wait for each other, as under Atlas's index lock. `made` gets what `create`
 * and `update` of a token that is there were handed.
 */
/**
 * Atlas's library tokens: `t1` and `t2` in `c1` to begin with. One older than tags (`tags` false) lists none, reads none
 * from `create`, and takes a change of nothing but tags for a change of nothing, as Atlas read only the fields it knew.
 */
export function standInTokens(library: StandInLibrary, made: unknown[], running: () => boolean = () => true, tags = true): Omit<AtlasApi['libraryTokens'], 'ring'> {
  const tokens = new Map<string, HeldToken>([
    ['t1', { id: 't1', name: 'Aboleth', collectionId: 'c1', imagePath: `${ASSETS}/Aboleth_1765900000000_k3j7d1.png`, statblockPath: 'Bestiary/Aboleth.md', tags: [] }],
    // Art outside Atlas's assets folder: the user's own picture, which Atlas never writes over.
    ['t2', { id: 't2', name: 'Bat', collectionId: 'c1', imagePath: 'Pictures/Bat.png', tags: [] }],
  ]);
  // A call under way when Atlas unloads stops at its next await, rejecting as an unloaded Atlas does.
  const read = async (): Promise<void> => {
    await library.read();
    if (!running()) throw new Error('Atlas VTT has unloaded.');
  };
  const requireCollection = async (call: string, collectionId: string): Promise<void> => {
    await read();
    if (!library.collections().some((collection) => collection.id === collectionId)) throw new Error(`Atlas ${call}: the library has no collection ${collectionId}.`);
  };
  const summary = ({ id, imagePath }: HeldToken): { id: string; imagePath: string } => Object.freeze({ id, imagePath });
  // Atlas writes tokens under its index lock: one create or update after the other.
  let lock: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const run = lock.then(work);
    lock = run.catch(() => undefined);
    return run;
  };
  return {
    list: async (collectionId) => {
      const id = nonEmpty(collectionId);
      if (!id) throw new Error('Atlas libraryTokens.list: collectionId names no collection.');
      await requireCollection('libraryTokens.list', id);
      return Object.freeze([...tokens.values()].filter((token) => token.collectionId === id).map(({ collectionId: _in, tags: listed, ...token }) => Object.freeze(tags ? { ...token, tags: Object.freeze([...listed]) } : token)));
    },
    create: async (value) => {
      if (typeof value !== 'object' || value === null) throw new Error('Atlas libraryTokens.create: the token is no object.');
      const input = value as Record<string, unknown>;
      const collectionId = nonEmpty(input.collectionId);
      const name = nonEmpty(input.name);
      if (!collectionId) throw new Error('Atlas libraryTokens.create: collectionId names no collection.');
      if (!name) throw new Error('Atlas libraryTokens.create: the token has no name.');
      const format = formatOf('libraryTokens.create', input.image);
      const statblockPath = input.statblockPath === undefined ? undefined : statblockPathOf('libraryTokens.create', input.statblockPath);
      const given = tags ? tagsOf('libraryTokens.create', input.tags) : undefined;
      return exclusive(async () => {
        await requireCollection('libraryTokens.create', collectionId);
        made.push(value);
        const id = `made${made.length}`;
        const token: HeldToken = { id, name, collectionId, imagePath: storedName(name, format), ...(statblockPath !== undefined && { statblockPath }), tags: given ?? [] };
        tokens.set(id, token);
        return summary(token);
      });
    },
    update: async (id, value) => {
      if (typeof id !== 'string') throw new Error('Atlas libraryTokens.update: id is no token id.');
      if (typeof value !== 'object' || value === null) throw new Error('Atlas libraryTokens.update: the change is no object.');
      const change = value as Record<string, unknown>;
      const name = change.name === undefined ? undefined : nonEmpty(change.name);
      if (name === null) throw new Error('Atlas libraryTokens.update: name is empty.');
      const statblockPath = change.statblockPath === undefined ? undefined : statblockPathOf('libraryTokens.update', change.statblockPath);
      const format = change.image === undefined ? undefined : formatOf('libraryTokens.update', change.image);
      const given = tags ? tagsOf('libraryTokens.update', change.tags) : undefined;
      if (name === undefined && statblockPath === undefined && format === undefined && given === undefined) throw new Error(`Atlas libraryTokens.update: the change names no name, image${tags ? ', statblockPath or tags' : ' or statblockPath'}.`);
      return exclusive(async () => {
        await read();
        const before = tokens.get(id);
        // A token deleted meanwhile: nothing is written, and the call answers null.
        if (!before) return null;
        made.push({ id, change: value });
        const stored = before.imagePath.startsWith(`${ASSETS}/`);
        const imagePath = !format ? before.imagePath : stored ? before.imagePath.replace(/\.[^./]+$/, `.${format}`) : storedName(name ?? before.name, format);
        const after: HeldToken = { ...before, imagePath, ...(name !== undefined && { name }), ...(statblockPath !== undefined && { statblockPath }), ...(given !== undefined && { tags: given }) };
        tokens.set(id, after);
        return summary(after);
      });
    },
    remove: async (ids) => {
      if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw new Error('Atlas libraryTokens.remove: ids is no list of token ids.');
      await exclusive(async () => {
        await library.read();
        if (running()) for (const id of ids) tokens.delete(id);
      });
    },
  };
}
