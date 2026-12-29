import { TFile, type App } from 'obsidian';
import type { CollectionSummary, CreatedToken, LibraryTokenSummary, NewToken, TokenChange, TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { TokenRing } from '../../src/atlas/tokenRing';
import type { MemoryApp } from '../scanJob/scanFixtures';

/** A token of Atlas's library as the stand-in holds it: its picture's bytes as text, as Atlas keeps them. */
export interface HeldToken {
  collectionId: string;
  name: string;
  picture: string;
  readonly imagePath: string;
  statblockPath: string | null;
  tags: string[];
}

/** Atlas's library as the API answers, with the user's own hand in it: renaming, deleting, moving, a token of their own. */
export interface AtlasTokens extends TokenLibrary {
  readonly held: Map<string, HeldToken>;
  /** Every call the importer made, in order: `create <collection> <name> <picture>`, `update <id> <change>`, `remove <ids>`, `list <collection>`. */
  readonly calls: string[];
  /** The user makes a token of their own in a collection; its id. */
  own(collectionId: string, name: string, picture?: string): string;
  /** The user renames, repaints, moves or deletes a token, or deletes a collection, in Atlas. */
  rename(id: string, name: string): void;
  repaint(id: string, picture: string): void;
  move(id: string, collectionId: string): void;
  delete(id: string): void;
  deleteCollection(id: string): void;
  /** `remove` throws its next `times` calls, as an Atlas that cannot take tokens out. */
  failRemove(times: number): void;
  /** `create` refuses the next token of `name`, once. */
  refuseCreate(name: string): void;
  /** The user sets a token's tags in Atlas. */
  retag(id: string, tags: readonly string[]): void;
}

/** Tags as Atlas keeps them: trimmed, an empty one left out, each once whatever its case. */
function cleanTags(tags: readonly string[]): string[] {
  const kept: string[] = [];
  for (const tag of tags.map((each) => each.trim())) if (tag && !kept.some((each) => each.toLowerCase() === tag.toLowerCase())) kept.push(tag);
  return kept;
}

const text = (bytes: ArrayBuffer): string => new TextDecoder().decode(bytes);
const bytesOf = (value: string): ArrayBuffer => new TextEncoder().encode(value).slice().buffer;

/**
 * A picture as Atlas keeps it: framed into its ring, as `libraryTokens.create` and `update` frame whatever they are handed
 * (`convertTokenArt(art, true)`), so a kept picture handed back is framed twice.
 */
export function framed(picture: string): string {
  return `framed(${picture})`;
}

/** An app over `base` whose vault also holds pictures, which Atlas's library writes and the importer may read. */
export function appWithPictures(base: MemoryApp): { readonly app: App; readonly pictures: Map<string, string> } {
  const pictures = new Map<string, string>();
  const fileAt = (path: string): TFile => Object.assign(new TFile(), { path, name: path.slice(path.lastIndexOf('/') + 1), basename: path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), extension: 'png' });
  const vault = base.app.vault;
  const app = {
    ...base.app,
    vault: Object.assign(Object.create(vault) as App['vault'], {
      getAbstractFileByPath: (path: string) => (pictures.has(path) ? fileAt(path) : vault.getAbstractFileByPath(path)),
      readBinary: async (file: TFile) => bytesOf(pictures.get(file.path) ?? ''),
    }),
  } as App;
  return { app, pictures };
}

/**
 * Atlas's library of tokens in the collections `named`, keeping each token's picture in `pictures` at its path, and framing
 * it in `ring`. One older than tags (`tags` false) lists none, makes a token without those it is handed, and refuses a
 * change that names nothing but tags, as Atlas before them read only the fields it knew.
 */
export function atlasTokens(pictures: Map<string, string>, named: readonly Pick<CollectionSummary, 'id' | 'name'>[] = [{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Deep dwellers' }], ring: TokenRing | null = null, tags = true): AtlasTokens {
  let collections: CollectionSummary[] = named.map((collection) => ({ ...collection, systemId: null, roles: null }));
  const held = new Map<string, HeldToken>();
  const calls: string[] = [];
  let made = 0;
  let removeFails = 0;
  const refused = new Set<string>();
  const keep = (id: string, token: HeldToken): void => {
    held.set(id, token);
    pictures.set(token.imagePath, token.picture);
  };
  const add = (collectionId: string, name: string, picture: string, statblockPath: string | null, given: readonly string[] = []): CreatedToken => {
    const id = `t${++made}`;
    const imagePath = `atlas-vtt/assets/${id}.png`;
    keep(id, { collectionId, name, picture, imagePath, statblockPath, tags: tags ? cleanTags(given) : [] });
    return { id, imagePath };
  };
  const hasCollection = (id: string): boolean => collections.some((collection) => collection.id === id);
  return {
    held,
    calls,
    ring: () => ring,
    collections: () => collections,
    defaultCollection: () => collections[0]?.id ?? null,
    newCollection: () => Promise.resolve(null),
    list: async (collectionId) => {
      calls.push(`list ${collectionId}`);
      if (!hasCollection(collectionId)) throw new Error('Atlas has no such collection.');
      return [...held].flatMap(([id, token]): LibraryTokenSummary[] => (token.collectionId === collectionId ? [{ id, name: token.name, imagePath: token.imagePath, statblockPath: token.statblockPath, tags: tags ? [...token.tags] : null }] : []));
    },
    create: async (token: NewToken) => {
      calls.push(`create ${token.collectionId} ${token.name} ${text(token.image)}`);
      if (!hasCollection(token.collectionId)) throw new Error('Atlas has no such collection.');
      if (refused.delete(token.name)) throw new Error('Atlas could not make the token.');
      return add(token.collectionId, token.name, framed(text(token.image)), token.statblockPath ?? null, token.tags);
    },
    update: async (id: string, change: TokenChange) => {
      calls.push(`update ${id} ${JSON.stringify({ ...change, ...(change.image ? { image: text(change.image) } : {}) })}`);
      const token = held.get(id);
      if (!token) return null;
      if (!tags && change.name === undefined && change.statblockPath === undefined && !change.image) throw new Error('the change names no name, image or statblockPath.');
      keep(id, {
        ...token,
        ...(tags && change.tags !== undefined ? { tags: cleanTags(change.tags) } : {}),
        ...(change.name !== undefined ? { name: change.name } : {}),
        ...(change.statblockPath !== undefined ? { statblockPath: change.statblockPath } : {}),
        ...(change.image ? { picture: framed(text(change.image)) } : {}),
      });
      return { id, imagePath: token.imagePath };
    },
    remove: async (ids) => {
      calls.push(`remove ${ids.join(',')}`);
      if (removeFails > 0) {
        removeFails--;
        throw new Error('Atlas could not take the tokens out.');
      }
      for (const id of ids) {
        const token = held.get(id);
        if (token) pictures.delete(token.imagePath);
        held.delete(id);
      }
    },
    own: (collectionId, name, picture = 'the user\'s own') => add(collectionId, name, framed(picture), null).id,
    rename: (id, name) => {
      const token = held.get(id);
      if (token) token.name = name;
    },
    repaint: (id, picture) => {
      const token = held.get(id);
      if (token) keep(id, { ...token, picture });
    },
    move: (id, collectionId) => {
      const token = held.get(id);
      if (token) token.collectionId = collectionId;
    },
    delete: (id) => {
      const token = held.get(id);
      if (token) pictures.delete(token.imagePath);
      held.delete(id);
    },
    deleteCollection: (id) => {
      collections = collections.filter((collection) => collection.id !== id);
      for (const [tokenId, token] of held) if (token.collectionId === id) held.delete(tokenId);
    },
    failRemove: (times) => {
      removeFails = times;
    },
    refuseCreate: (name) => {
      refused.add(name);
    },
    retag: (id, given) => {
      const token = held.get(id);
      if (token) token.tags = cleanTags(given);
    },
  };
}
