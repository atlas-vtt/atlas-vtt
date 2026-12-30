import { parseYaml, stringifyYaml, TFile, TFolder, type App, type TAbstractFile } from 'obsidian';
import type { Atlas } from '../../src/atlas/atlas';
import type { CollectionSummary, NewToken, TokenChange, TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { TokenRing } from '../../src/atlas/tokenRing';
import type { DraftPdf } from '../../src/book/pdfRecord';
import { parseDoubt } from '../../src/scanJob/doubtKind';
import type { BookAdapter } from '../../src/store/bookFiles';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import type { NoteVault } from '../../src/scanJob/noteWriter';
import type { ReadStatblock, StatblockFields } from '../../src/scanJob/scanJobTypes';

/** Stand-ins for the scan job's tests: statblocks as the reader hands them on, and a vault in memory. */

/** A PDF as a draft knows it, opened from outside the vault unless `more` says where it lies. */
export function bookPdf(sha256: string, fileName: string, pageCount: number, more: Partial<DraftPdf> = {}): DraftPdf {
  return { sha256, fileName, pageCount, vaultPath: null, byteLength: null, firstPage: null, ...more };
}

/** A statblock as read, its doubts given by their stored forms. */
export function statblock(index: number, fields: StatblockFields, flags: readonly string[] = []): ReadStatblock {
  return { id: `statblock-${index}`, page: index, rect: [36, 72, 300, 400], fields, doubts: flags.map(parseDoubt) };
}

/** A statblock with every key the 5E template of the 2024 rules has a field for. */
export function fiveE(index: number, name: string, extra: StatblockFields = {}, flags: readonly string[] = []): ReadStatblock {
  return statblock(index, {
    name,
    size: 'Large',
    type: 'Aberration',
    alignment: 'Lawful Evil',
    ac: 17,
    initiative: 7,
    hp: 150,
    hit_dice: '20d10 + 40',
    speed: '10 ft., Swim 40 ft.',
    stats: [21, 9, 15, 18, 15, 18],
    saves: [{ constitution: 6 }, { intelligence: 8 }],
    skillsaves: [{ history: 12 }],
    senses: 'Darkvision 120 ft.; Passive Perception 20',
    languages: 'Deep Speech; telepathy 120 ft.',
    cr: '10',
    traits: [{ name: 'Amphibious', desc: 'It can breathe air and water.' }],
    actions: [{ name: 'Multiattack', desc: 'It makes two attacks.' }],
    ...extra,
  }, flags);
}

export interface MemoryVault extends NoteVault {
  readonly files: Map<string, string>;
  readonly pictures: Map<string, ArrayBuffer>;
  readonly folders: Set<string>;
  readonly trashed: string[];
}

export function memoryVault(files: Readonly<Record<string, string>> = {}, folders: readonly string[] = []): MemoryVault {
  const held = new Map(Object.entries(files));
  const pictures = new Map<string, ArrayBuffer>();
  const made = new Set(folders);
  const trashed: string[] = [];
  const taken = (path: string): boolean => held.has(path) || pictures.has(path);
  const fresh = (path: string): void => {
    if (taken(path)) throw new Error('File already exists.');
  };
  const there = (path: string): void => {
    if (!taken(path)) throw new Error(`${path} is no longer in the vault.`);
  };
  return {
    files: held,
    pictures,
    folders: made,
    trashed,
    exists: (path) => taken(path) || made.has(path),
    createFolder: async (path) => {
      made.add(path);
    },
    fileNames: (folder, extension) => [...held.keys(), ...pictures.keys()].flatMap((path) => {
      const at = path.lastIndexOf('/');
      return path.slice(0, Math.max(0, at)) === folder && path.endsWith(`.${extension}`) ? [path.slice(at + 1, -extension.length - 1)] : [];
    }),
    folderNames: (folder) => {
      const under = folder ? `${folder}/` : '';
      return [...new Set([...made, ...[...held.keys(), ...pictures.keys()].map((path) => path.slice(0, Math.max(0, path.lastIndexOf('/'))))].flatMap((path) => (path.startsWith(under) && path !== folder ? [path.slice(under.length).split('/')[0] ?? ''] : [])))].filter((name) => name !== '');
    },
    create: async (path, text) => {
      fresh(path);
      held.set(path, text);
    },
    createBinary: async (path, data) => {
      fresh(path);
      pictures.set(path, data);
    },
    replace: async (path, text) => {
      there(path);
      held.set(path, text);
    },
    replaceBinary: async (path, data) => {
      there(path);
      pictures.set(path, data);
    },
    read: async (path) => held.get(path) ?? null,
    readBinary: async (path) => pictures.get(path) ?? null,
    trash: async (path) => {
      held.delete(path);
      pictures.delete(path);
      trashed.push(path);
    },
    patchProperties: async (path, set, remove) => {
      there(path);
      const match = /^---\n([\s\S]*?)\n?---\n/.exec(held.get(path) ?? '');
      const text = held.get(path) ?? '';
      const properties = { ...(match ? parseYaml(match[1] ?? '') : {}) as Record<string, unknown>, ...set };
      for (const key of remove) Reflect.deleteProperty(properties, key);
      held.set(path, `---\n${stringifyYaml(properties)}---\n${match ? text.slice(match[0].length) : text}`);
    },
  };
}

export interface MemoryApp {
  readonly app: App;
  readonly files: Map<string, string>;
  readonly trashed: string[];
  /** The user changes a note, and the vault says so. */
  change(path: string, text: string): void;
}

/** As much of an `App` as a scan job touches: files in memory, folders, the trash, and word of a changed file. */
/** A vault in memory of `files`; two over one map are one vault. */
const LIBRARY_PICTURE = /^(?:Atlas|atlas-vtt)\/.+\.\w+$/;

export function memoryApp(files: Readonly<Record<string, string>> | Map<string, string> = {}): MemoryApp {
  const held = files instanceof Map ? files : new Map(Object.entries(files));
  const folders = new Set<string>();
  const trashed: string[] = [];
  const listeners = new Map<string, Set<(file: TAbstractFile) => void>>();
  const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
  const fileAt = (path: string): TFile => {
    const name = path.slice(path.lastIndexOf('/') + 1);
    const dot = name.lastIndexOf('.');
    return Object.assign(new TFile(), { path, name, basename: dot > 0 ? name.slice(0, dot) : name, extension: dot > 0 ? name.slice(dot + 1) : '' });
  };
  const folderAt = (path: string): TFolder => Object.assign(new TFolder(), {
    path,
    children: [...held.keys()].filter((file) => parentOf(file) === path).map(fileAt),
  });
  const app = {
    vault: {
      getFiles: (): TFile[] => [...held.keys()].map(fileAt),
      getRoot: (): TFolder => folderAt(''),
      // A folder that holds a file is there, as in a vault.
      // Atlas keeps its tokens' pictures in the vault: the stand-ins of its library say so without writing them.
      getAbstractFileByPath: (path: string): TAbstractFile | null => (held.has(path) || LIBRARY_PICTURE.test(path) ? fileAt(path) : folders.has(path) || [...held.keys()].some((file) => file.startsWith(`${path}/`)) ? folderAt(path) : null),
      createFolder: async (path: string): Promise<void> => {
        folders.add(path);
      },
      create: async (path: string, text: string): Promise<void> => {
        if (held.has(path)) throw new Error('File already exists.');
        held.set(path, text);
      },
      modify: async (file: TFile, text: string): Promise<void> => {
        held.set(file.path, text);
      },
      read: async (file: TFile): Promise<string> => held.get(file.path) ?? '',
      cachedRead: async (file: TFile): Promise<string> => held.get(file.path) ?? '',
      on: (name: string, callback: (file: TAbstractFile) => void) => {
        const heard = listeners.get(name) ?? new Set();
        heard.add(callback);
        listeners.set(name, heard);
        return { name, callback };
      },
      offref: (ref: { name: string; callback: (file: TAbstractFile) => void }): void => {
        listeners.get(ref.name)?.delete(ref.callback);
      },
    },
    fileManager: {
      trashFile: async (file: TAbstractFile): Promise<void> => {
        held.delete(file.path);
        trashed.push(file.path);
      },
      processFrontMatter: async (file: TFile, change: (frontmatter: Record<string, unknown>) => void): Promise<void> => {
        const text = held.get(file.path) ?? '';
        const match = /^---\n([\s\S]*?)\n?---\n/.exec(text);
        const frontmatter = { ...(match ? parseYaml(match[1] ?? '') : {}) as Record<string, unknown> };
        change(frontmatter);
        held.set(file.path, `---\n${stringifyYaml(frontmatter)}---\n${match ? text.slice(match[0].length) : text}`);
      },
    },
  };
  const change = (path: string, text: string): void => {
    held.set(path, text);
    for (const callback of listeners.get('modify') ?? []) callback(fileAt(path));
  };
  // Only what the scan job calls is there; the job is handed it as the app.
  return { app: app as unknown as App, files: held, trashed, change };
}

/** The plugin's folder in memory: text files in `files`, pictures in `binary`, and a clock that stamps each write. */
export function memoryAdapter(): BookAdapter & { files: Map<string, string>; binary: Map<string, ArrayBuffer> } {
  const files = new Map<string, string>();
  const binary = new Map<string, ArrayBuffer>();
  const folders = new Set<string>();
  const written = new Map<string, number>();
  const has = (path: string): boolean => files.has(path) || binary.has(path);
  let clock = 0;
  const adapter = {
    files,
    binary,
    exists: async (path: string): Promise<boolean> => has(path) || folders.has(path) || [...files.keys(), ...binary.keys()].some((file) => file.startsWith(`${path}/`)),
    read: async (path: string): Promise<string> => {
      const text = files.get(path);
      if (text === undefined) throw new Error('No such file.');
      return text;
    },
    write: async (path: string, data: string): Promise<void> => {
      files.set(path, data);
      written.set(path, ++clock);
    },
    writeBinary: async (path: string, data: ArrayBuffer): Promise<void> => {
      binary.set(path, data);
      written.set(path, ++clock);
    },
    rename: async (from: string, to: string): Promise<void> => {
      if (has(to)) throw new Error('Destination file already exists!');
      const text = files.get(from);
      const data = binary.get(from);
      if (text !== undefined) files.set(to, text);
      if (data !== undefined) binary.set(to, data);
      written.set(to, written.get(from) ?? 0);
      files.delete(from);
      binary.delete(from);
    },
    list: async (path: string): Promise<{ files: string[] }> => ({ files: [...files.keys(), ...binary.keys()].filter((file) => file.startsWith(`${path}/`) && !file.slice(path.length + 1).includes('/')) }),
    stat: async (path: string): Promise<{ mtime: number } | null> => (has(path) ? { mtime: written.get(path) ?? 0 } : null),
    remove: async (path: string): Promise<void> => {
      files.delete(path);
      binary.delete(path);
    },
    mkdir: async (path: string): Promise<void> => {
      folders.add(path);
    },
    getResourcePath: (path: string): string => `app://local/${path}?${++clock}`,
  };
  return adapter;
}

export interface LibraryStandIn extends TokenLibrary {
  /** Every token asked for, in order, with its picture's bytes as text. */
  readonly made: (Omit<NewToken, 'image'> & { readonly image: string })[];
  /** Every change asked for, in order, with the new picture's bytes as text. */
  readonly updated: { readonly id: string; readonly change: Omit<TokenChange, 'image'> & { readonly image?: string } }[];
  /** Every call to take tokens out. */
  readonly removed: (readonly string[])[];
  /** Names Atlas refuses to make or change a token of, once each. */
  readonly refuse: Set<string>;
  /** Ids of tokens the user deleted in Atlas. */
  readonly gone: Set<string>;
  /** Puts a token into a collection as if Atlas had made it before; its id is handed back. */
  hold(token: { readonly collectionId: string; readonly name: string; readonly statblockPath?: string }): string;
}

/** Atlas's collections (of no game system and without kinds of their own where they name none) and library tokens: `t1`, `t2`, … with their pictures under `Atlas/tokens/`; a changed token keeps its id and picture file. */
export function tokenLibrary(named: readonly (Pick<CollectionSummary, 'id' | 'name'> & Partial<CollectionSummary>)[] = [{ id: 'c1', name: 'Monsters' }], ring: TokenRing | null = null): LibraryStandIn {
  const collections: readonly CollectionSummary[] = named.map((collection) => ({ systemId: null, roles: null, ...collection }));
  const made: LibraryStandIn['made'] = [];
  const updated: LibraryStandIn['updated'] = [];
  const removed: (readonly string[])[] = [];
  const refuse = new Set<string>();
  const gone = new Set<string>();
  const held = new Map<string, { collectionId: string; name: string; imagePath: string; statblockPath: string | null; tags: readonly string[]; key?: string }>();
  const text = (image: ArrayBuffer): string => new TextDecoder().decode(image);
  let earlier = 0;
  return {
    made,
    updated,
    removed,
    refuse,
    gone,
    collections: () => collections,
    defaultCollection: () => collections[0]?.id ?? null,
    newCollection: () => Promise.resolve(null),
    hold: (token) => {
      const id = `old${++earlier}`;
      held.set(id, { collectionId: token.collectionId, name: token.name, imagePath: `Atlas/tokens/${token.name} ${id}.png`, statblockPath: token.statblockPath ?? null, tags: [] });
      return id;
    },
    list: async (collectionId) => {
      if (!collections.some((collection) => collection.id === collectionId)) throw new Error('Atlas has no such collection.');
      return [...held].flatMap(([id, token]) => (token.collectionId === collectionId && !gone.has(id) ? [{ id, name: token.name, imagePath: token.imagePath, statblockPath: token.statblockPath, tags: token.tags, ...(token.key !== undefined ? { key: token.key } : {}) }] : []));
    },
    create: async (token) => {
      if (refuse.delete(token.name)) throw new Error('Atlas could not make the token.');
      made.push({ ...token, image: text(token.image) });
      const id = `t${made.length}`;
      const imagePath = `Atlas/tokens/${token.name} ${made.length}.png`;
      held.set(id, { collectionId: token.collectionId, name: token.name, imagePath, statblockPath: token.statblockPath ?? null, tags: token.tags ?? [], ...(token.key !== undefined ? { key: token.key } : {}) });
      return { id, imagePath };
    },
    update: async (id, change) => {
      const token = held.get(id);
      if (!token || gone.has(id)) return null;
      if (refuse.delete(change.name ?? token.name)) throw new Error('Atlas could not change the token.');
      const { image, ...rest } = change;
      updated.push({ id, change: image ? { ...rest, image: text(image) } : rest });
      if (change.name !== undefined) token.name = change.name;
      if (change.statblockPath !== undefined) token.statblockPath = change.statblockPath;
      if (change.tags !== undefined) token.tags = change.tags;
      return { id, imagePath: token.imagePath };
    },
    remove: async (ids) => {
      removed.push(ids);
      for (const id of ids) held.delete(id);
    },
    ring: () => ring,
  };
}

/** An Atlas with the parts given, and none of the others. */
export function atlasWith(parts: Partial<Atlas>): Atlas {
  return { sheet: null, tokens: null, systems: null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null, ...parts };
}

/** A new draft (`draftOf`) every statblock of which the user ticked. */
export const tickedDraftOf: typeof draftOf = (...made) => draftReducer(draftOf(...made), { type: 'tickAll', included: true });
