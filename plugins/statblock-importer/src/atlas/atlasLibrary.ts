/**
 * The parts of Atlas's library a scanned book uses: the templates it lists, the statblock sheet of its note panel, its
 * collections and the tokens of its library. Read by shape, never imported from Atlas; `atlas.ts` reads them once each
 * time Atlas comes, and every answer Atlas gives is checked before the book uses it.
 */

import { callOf, isRecord, isString, listOf } from './apiShape';
import { rolesOf, type StatblockRole } from './gameSystems';
import { ringReader, type TokenRing } from './tokenRing';

export interface TemplateSummary {
  readonly id: string;
  readonly name: string;
  readonly builtIn: boolean;
}

export interface CollectionSummary {
  readonly id: string;
  readonly name: string;
  /** The game system it was set from; `null` for none. */
  readonly systemId: string | null;
  /** The kinds of statblock it writes, its own where its settings set them, else its system's; `null` where it names none. */
  readonly roles: readonly StatblockRole[] | null;
}

export interface StatblockSheetProps {
  /** A template of Atlas's library. */
  readonly templateId?: string;
  /** A template not in the library yet, as its file would hold it; it wins over `templateId`. */
  readonly template?: unknown;
  /** Shaped as the note's frontmatter. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Every value after each edit the user commits. */
  readonly onChange: (values: Record<string, unknown>) => void;
  /** The art the sheet's Image block shows; a click on it opens Atlas's token panel, whose choice Atlas hands back. Without it the block takes no clicks. */
  readonly art?: SheetArt;
  /**
   * Doubts shown beside the values they are about, by a field's key or `<key>.<n>` for column n of a
   * Table's first row. An Atlas without marks draws the sheet without them.
   */
  readonly marks?: Readonly<Record<string, FieldMark>>;
  /** A mark's check was pressed: the user accepts the value it doubts. */
  readonly onAccept?: (key: string) => void;
  /** The key of the value under the pointer (`<key>.<n>` in a Table's first row), `null` once it left. */
  readonly onHover?: (key: string | null) => void;
  /**
   * A "Point on page" button beside a hovered value calls it with the value's key: the user shows where the
   * value is printed. An older Atlas draws no button, and values are fixed from the card and by editing only.
   */
  readonly onFix?: (key: string) => void;
}

export interface FieldMark {
  /** The doubt in plain words, shown as it is. */
  readonly text: string;
  /** `changed`: a muted dot saying the value was changed by a fix, not a doubt. */
  readonly tone?: 'doubt' | 'changed';
}

export interface SheetArt {
  /** Any address an image loads from (a vault resource path, a `blob:` or `data:` address); `null`: an empty socket. */
  readonly src: string | null;
  /** The vault path of the file `src` shows: a library token's art is drawn with the token's look. An older Atlas ignores it. */
  readonly imagePath?: string;
  /** The collection whose tokens Atlas's panel lists; Atlas's default collection without it. */
  readonly collectionId?: string;
  /** A way to art that only the importer has, as a button in Atlas's panel, which closes as it is pressed. An older Atlas shows none. */
  readonly pick?: { readonly label: string; readonly run: () => void };
  /** What the user chose in Atlas's token panel; Atlas writes nothing itself. */
  readonly onChoose: (choice: ArtChoice) => void;
}

/** A choice in Atlas's token panel: a token of its library, a picture of the vault, or no art. */
export type ArtChoice =
  | { readonly kind: 'token'; readonly tokenId: string; readonly imagePath: string; readonly name: string; readonly linkedNote: string | null }
  | { readonly kind: 'image'; readonly path: string }
  | { readonly kind: 'remove' };

export interface SheetHandle {
  update(props: StatblockSheetProps): void;
  destroy(): void;
}

export type MountSheet = (host: HTMLElement, props: StatblockSheetProps) => SheetHandle;

/** The whole art behind a token's square picture, which its GM can move and let come over the ring; an Atlas older than that takes the square alone. */
export interface WholeArt {
  readonly image: ArrayBuffer;
  /** The square of it the token's picture shows, in fractions of its width. */
  readonly frame: { readonly x: number; readonly y: number; readonly side: number };
}

export interface NewToken {
  readonly collectionId: string;
  readonly name: string;
  /** The token's picture as PNG bytes. */
  readonly image: ArrayBuffer;
  readonly whole?: WholeArt;
  /** The statblock note the token is linked to; Atlas does not write the note. */
  readonly statblockPath?: string;
  /** Its tags, which Atlas registers in the collection; an Atlas older than tags makes the token without them. */
  readonly tags?: readonly string[];
  /** What the importer knows it by, kept with it whatever the user makes of it; an Atlas older than that ignores it. */
  readonly key?: string;
}

export interface CreatedToken {
  readonly id: string;
  /** The vault file Atlas keeps the token's picture in. */
  readonly imagePath: string;
}

/** A token the user made in Atlas's token creator, in the collection they chose there. */
export interface MadeToken extends CreatedToken {
  readonly collectionId: string;
}

/** A token of a collection as Atlas lists it. */
export interface LibraryTokenSummary {
  readonly id: string;
  readonly name: string;
  /** The vault file Atlas keeps the token's picture in. */
  readonly imagePath: string;
  /** The statblock note it is linked to; `null` for none. */
  readonly statblockPath: string | null;
  /** Its tags by the names the asset manager shows; `null` from an Atlas older than tags, which takes none. */
  readonly tags: readonly string[] | null;
  /** When it was last changed, by whomever; absent from an Atlas that does not say. */
  readonly modifiedAt?: number;
  /** The key it was made with (`NewToken.key`). */
  readonly key?: string;
}

/** What changes of a library token; a part left out stays as it is. */
export interface TokenChange {
  readonly name?: string;
  /** The token's new picture as PNG bytes. */
  readonly image?: ArrayBuffer;
  readonly whole?: WholeArt;
  /** `null` takes its link away, which an Atlas older than that refuses. */
  readonly statblockPath?: string | null;
  /** Tags that replace the token's own; only for an Atlas that lists tags, as an older one refuses a change of them alone. */
  readonly tags?: readonly string[];
}

/** Atlas's collections and the tokens of its library: a book puts tokens into a collection only with both. */
export interface TokenLibrary {
  collections(): readonly CollectionSummary[];
  defaultCollection(): string | null;
  /** Atlas's own dialog for a new collection; `null` where the user cancelled it. */
  newCollection(): Promise<CollectionSummary | null>;
  /** The tokens of a collection; rejects for a collection Atlas does not have. */
  list(collectionId: string): Promise<readonly LibraryTokenSummary[]>;
  create(token: NewToken): Promise<CreatedToken>;
  /**
   * Opens Atlas's token creator on `tokens`, with `collectionId` chosen, and answers once the user closed it: what they
   * made of each, in the order given, `null` for one they did not make. Absent where Atlas has none to open.
   */
  readonly makeWithUser?: (tokens: readonly Omit<NewToken, 'collectionId'>[], collectionId: string) => Promise<readonly (MadeToken | null)[]>;
  /**
   * Changes a token and keeps its id, so maps that placed it keep it. New art goes over the same
   * picture file where its format stays. `null`: Atlas has no token of that id (the user deleted it).
   */
  update(id: string, change: TokenChange): Promise<CreatedToken | null>;
  remove(ids: readonly string[]): Promise<void>;
  /**
   * Where a token's ring lies over its picture now: the user may change it at any time. `null` where Atlas does not say,
   * and a picture is the square as framed.
   */
  ring(): TokenRing | null;
}

/** `tokens` with its ring read once, now: a save that crops for a ring records that ring, whatever the user changes meanwhile. */
export function holdingRing(tokens: TokenLibrary): TokenLibrary {
  const ring = tokens.ring();
  const { makeWithUser } = tokens;
  return {
    ...(makeWithUser ? { makeWithUser } : {}),
    collections: () => tokens.collections(),
    defaultCollection: () => tokens.defaultCollection(),
    newCollection: () => tokens.newCollection(),
    list: (collectionId) => tokens.list(collectionId),
    create: (token) => tokens.create(token),
    update: (id, change) => tokens.update(id, change),
    remove: (ids) => tokens.remove(ids),
    ring: () => ring,
  };
}

/** Atlas's collections as it lists them now; none where it could not list them. */
export function collectionsOf(tokens: TokenLibrary): readonly CollectionSummary[] {
  try {
    return tokens.collections();
  } catch (error: unknown) {
    console.error('[Atlas Books] Atlas could not list its collections', error);
    return [];
  }
}

/** Whether Atlas has lost the collection `id`: its list of them lacks it. An Atlas that cannot list them loses none. */
export function collectionGone(tokens: TokenLibrary, id: string): boolean {
  try {
    return !tokens.collections().some((collection) => collection.id === id);
  } catch {
    return false;
  }
}

/** The collection's name as Atlas has it; `null` where Atlas does not say. */
export function collectionName(tokens: TokenLibrary | null, id: string | null): string | null {
  try {
    return tokens?.collections().find((collection) => collection.id === id)?.name ?? null;
  } catch {
    return null;
  }
}

function templateOf(value: unknown): TemplateSummary | null {
  return isRecord(value) && isString(value.id) && isString(value.name) && typeof value.builtIn === 'boolean' ? { id: value.id, name: value.name, builtIn: value.builtIn } : null;
}

function collectionOf(value: unknown): CollectionSummary | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.name)) return null;
  return { id: value.id, name: value.name, systemId: isString(value.systemId) && value.systemId !== '' ? value.systemId : null, roles: rolesOf(value.statblockRoles) };
}

/** A choice Atlas's token panel handed back, checked; `null` where it is none. */
export function artChoiceOf(value: unknown): ArtChoice | null {
  if (!isRecord(value)) return null;
  if (value.kind === 'remove') return { kind: 'remove' };
  if (value.kind === 'image') return isString(value.path) && value.path !== '' ? { kind: 'image', path: value.path } : null;
  if (value.kind !== 'token') return null;
  const { tokenId, imagePath, name, linkedNote } = value;
  if (!isString(tokenId) || tokenId === '' || !isString(imagePath) || imagePath === '' || !isString(name) || !(linkedNote === null || isString(linkedNote))) return null;
  return { kind: 'token', tokenId, imagePath, name, linkedNote };
}

function handleOf(value: unknown): SheetHandle {
  const update = callOf(value, 'update');
  const destroy = callOf(value, 'destroy');
  if (!update || !destroy) throw new Error('Atlas mounted no statblock sheet.');
  return { update: (props) => void update(props), destroy: () => void destroy() };
}

function createdOf(value: unknown): CreatedToken {
  if (!isRecord(value) || !isString(value.id) || !isString(value.imagePath)) throw new Error('Atlas made no token.');
  return { id: value.id, imagePath: value.imagePath };
}

function madeOf(value: unknown): MadeToken | null {
  if (value === null || value === undefined) return null;
  const token = createdOf(value);
  const { collectionId } = value as Record<string, unknown>;
  if (!isString(collectionId)) throw new Error('Atlas made a token in no collection.');
  return { ...token, collectionId };
}

function tokenSummaryOf(value: unknown): LibraryTokenSummary | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.name) || !isString(value.imagePath)) return null;
  const { statblockPath } = value;
  if (statblockPath !== undefined && !isString(statblockPath)) return null;
  const { tags } = value;
  const listed = Array.isArray(tags) && tags.every(isString) ? (tags as readonly string[]) : null;
  return { id: value.id, name: value.name, imagePath: value.imagePath, statblockPath: statblockPath ?? null, tags: listed, ...(typeof value.modifiedAt === 'number' ? { modifiedAt: value.modifiedAt } : {}), ...(isString(value.key) ? { key: value.key } : {}) };
}

export function tokenLibraryOf(api: Record<string, unknown>): TokenLibrary | null {
  const list = callOf(api.collections, 'list');
  const listTokens = callOf(api.libraryTokens, 'list');
  const defaultId = callOf(api.collections, 'defaultId');
  const createWithDialog = callOf(api.collections, 'createWithDialog');
  const create = callOf(api.libraryTokens, 'create');
  const update = callOf(api.libraryTokens, 'update');
  const remove = callOf(api.libraryTokens, 'remove');
  const createTokens = callOf(api.assetManager, 'createTokens');
  if (!list || !defaultId || !createWithDialog || !listTokens || !create || !update || !remove) return null;
  return {
    collections: () => listOf(list(), collectionOf),
    defaultCollection: () => {
      const id = defaultId();
      return isString(id) ? id : null;
    },
    newCollection: async () => collectionOf(await createWithDialog()),
    list: async (collectionId) => {
      const listed: unknown = await listTokens(collectionId);
      // An answer that is no list would hide the tokens a save looks for, and the save would make them again.
      if (!Array.isArray(listed)) throw new Error('Atlas listed no tokens.');
      return listOf(listed, tokenSummaryOf);
    },
    create: async (token) => createdOf(await create(token)),
    ...(createTokens ? {
      makeWithUser: async (tokens, collectionId) => {
        const made: unknown = await createTokens([...tokens], collectionId);
        return tokens.map((_, at) => madeOf(Array.isArray(made) ? made[at] : null));
      },
    } : {}),
    update: async (id, change) => {
      const updated: unknown = await update(id, change);
      return updated === null ? null : createdOf(updated);
    },
    remove: async (ids) => {
      await remove(ids);
    },
    ring: ringReader(api.libraryTokens),
  };
}

/** Atlas's list of its library's templates; `null` where it has none. */
export function templateListOf(api: Record<string, unknown>): (() => readonly TemplateSummary[]) | null {
  const templates = callOf(api.statblocks, 'templates');
  return templates ? () => listOf(templates(), templateOf) : null;
}

/** Atlas's statblock sheet; `null` where it has none. */
export function sheetOf(api: Record<string, unknown>): MountSheet | null {
  const sheet = callOf(api.statblocks, 'sheet');
  return sheet ? (host, props) => handleOf(sheet(host, props)) : null;
}
