/**
 * Atlas's plugin API 0.3 as the contract of 2026-12-17 (`plans/2026-12-17-importer-as-companion.md`) writes it, and a
 * stand-in for it that answers as Atlas does. The one place the tests meet Atlas: at integration, the types below give
 * way to Atlas's own (`src/app/api/apiTypes.ts`, `apiBookTypes.ts`), and the stand-in must still satisfy them.
 */

import type { DiceRollOptions, RollPiece } from '../../src/atlas/atlasDice';
import { booksFile, standInBooks, type BooksFile, type StandInBooks, type Turn } from './atlasStandInBooks';
import { GENERIC_ROLES, later, standInCollections, standInLibrary, standInTokens, type HeldCollection, type StandInLibrary } from './atlasStandInLibrary';
import { standInViews, type StandInViews } from './atlasStandInViews';
import { standInHandout } from './standInHandout';
import { bookRolls } from './standInRolls';

type Remove = () => void;

interface ApiVersion { readonly major: number; readonly minor: number }

export interface BookStatus { readonly line: string; readonly progress: number | null }

export interface BookMenuItem { readonly title: string; readonly icon: string; readonly run: () => void }

export interface BookProvider {
  readonly id: string;
  open(bookId: string): void;
  openAt?(bookId: string, subpath: string): void;
  add(collectionId: string): void;
  drop(file: File | { readonly path: string }, collectionId: string): void;
  status(bookId: string): BookStatus | null;
  subscribe(listener: () => void): Remove;
  menu?(bookId: string): readonly BookMenuItem[];
  forget(bookId: string): Promise<void>;
  /** Newer Atlases only: the book read in a box of Atlas's DM screen; the function returned takes it away. */
  show?(bookId: string, host: HTMLElement): Remove;
  /** `by`: the user moved the book in the asset manager, or Atlas placed it (a collection renamed or gone, a hand-in naming one it does not hold). */
  collectionChanged(bookId: string, collectionId: string, by: 'user' | 'atlas'): void;
}

export interface BookUpsert {
  readonly id: string;
  readonly name: string;
  readonly collectionId: string | null;
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  readonly workedAt?: number | null;
}

export interface BookSummary {
  readonly id: string;
  readonly name: string;
  readonly collectionId: string;
  readonly tags: readonly string[];
  readonly coverPath: string | null;
  readonly pdfPath: string | null;
  readonly provider: string;
}

export type AssetManagerTabId = 'scenes' | 'maps' | 'encounters' | 'tokens' | 'party' | 'books';

/** What `assetManager.open` shows as the manager opens: library assets selected by id, or a search. */
export interface AssetManagerShow { readonly ids?: readonly string[]; readonly search?: string }

export interface ViewOverlayHost {
  readonly el: HTMLElement;
  readonly onGone: (listener: () => void) => Remove;
  readonly setModal: (modal: boolean) => void;
}

export interface AtlasApi {
  readonly apiVersion: ApiVersion;
  readonly atlasVersion: string;
  readonly appearance: { readonly addSetting: (mount: (el: HTMLElement) => (() => void) | void) => Remove };
  readonly tokens: {
    readonly addOverlay: (overlay: unknown) => Remove;
    readonly list: () => readonly unknown[];
    readonly cellSize: () => number | null;
    readonly onChange: (listener: () => void) => Remove;
    readonly place: (moves: readonly unknown[]) => void;
  };
  readonly statblocks: {
    readonly templates: () => readonly unknown[];
    readonly sheet: (host: HTMLElement, props: unknown) => { update: (props: unknown) => void; destroy: () => void };
  };
  readonly gameSystems: { readonly list: () => readonly unknown[] };
  readonly collections: {
    readonly list: () => readonly unknown[];
    readonly defaultId: () => string | null;
    readonly createWithDialog: () => Promise<unknown>;
  };
  readonly libraryTokens: {
    readonly list: (collectionId: string) => Promise<readonly unknown[]>;
    readonly create: (token: unknown) => Promise<unknown>;
    readonly update: (id: string, change: unknown) => Promise<unknown>;
    readonly remove: (ids: readonly string[]) => Promise<void>;
    readonly ring: () => unknown;
  };
  readonly books: {
    readonly setProvider: (provider: BookProvider) => Remove;
    readonly upsert: (book: BookUpsert) => Promise<void>;
    readonly remove: (id: string) => Promise<void>;
    /** Resolves once Atlas has read its books file. */
    readonly list: () => Promise<readonly BookSummary[]>;
  };
  readonly assetManager: {
    readonly open: (tab?: AssetManagerTabId, show?: AssetManagerShow) => void;
    readonly close: () => void;
  };
  readonly views: { readonly overlayHost: () => Promise<ViewOverlayHost | null> };
  /** Newer Atlases only, under the same API version. */
  readonly playerView?: {
    readonly showImage: (image: ArrayBuffer, name: string) => Promise<boolean>;
    readonly handoutShown?: () => boolean;
    readonly onHandoutChange?: (listener: () => void) => Remove;
    readonly takeBackHandout?: () => void;
  };
  /** Newer Atlases only, under the same API version. */
  readonly dice?: { readonly roll: (formula: string, options?: DiceRollOptions) => boolean; readonly rolls: (text: string) => readonly RollPiece[] };
}

/** A picture shown to the players, as Atlas was handed it. */
export interface ShownImage {
  readonly image: ArrayBuffer;
  readonly name: string;
}

/** Whether `bytes` begin as a PNG or a WebP file does, the formats Atlas shows to players. */
function playerFormat(bytes: ArrayBuffer): boolean {
  const head = [...new Uint8Array(bytes.slice(0, 12))];
  const png = [0x89, 0x50, 0x4e, 0x47].every((byte, at) => head[at] === byte);
  const webp = String.fromCharCode(...head.slice(0, 4)) === 'RIFF' && String.fromCharCode(...head.slice(8, 12)) === 'WEBP';
  return png || webp;
}

/** Atlas's API with what the test reads back of it: what plugins handed in, opened, closed and made. */
export interface AtlasStandIn {
  readonly api: AtlasApi;
  readonly books: StandInBooks;
  /** The handout players are shown, as Atlas keeps it: a test shows one from elsewhere in Atlas, or takes it back in Atlas's bar (`set`). */
  readonly handout: { readonly shown: () => boolean; readonly set: (shown: boolean) => void };
  /** Every picture `playerView.showImage` showed. */
  readonly shown: ShownImage[];
  /** Every formula `dice.roll` rolled, with its options. */
  readonly rolled: { readonly formula: string; readonly options?: DiceRollOptions }[];
  /** Every `assetManager.open`, with the tab asked for. */
  readonly opened: (AssetManagerTabId | undefined)[];
  /** What each `assetManager.open` was asked to show, in the same order; `undefined` for nothing, or an Atlas that reads none. */
  readonly shows: (AssetManagerShow | undefined)[];
  /** How often `assetManager.close` was called. */
  readonly closes: { count: number };
  /** What `libraryTokens.create` and `update` were handed. */
  readonly made: unknown[];
  /** Atlas's asset index, whose collections are none until it is read. */
  readonly library: StandInLibrary;
  /** Atlas's views, in tabs of their own. */
  readonly views: StandInViews;
  /** The overlay host of the active view, made on the first `overlayHost()` that brought it forward; `null` before. */
  readonly overlay: () => HTMLElement | null;
  /** Every `setModal` that reached a host, in order. */
  readonly modal: boolean[];
  /** A menu of Atlas's controls at the active view's bottom left opens (`true`) or closes. */
  readonly setCornerBusy: (busy: boolean) => void;
  /** The active view closes: its host leaves with it, and `onGone`'s listeners hear it once. */
  readonly closeView: () => void;
  /** Atlas unloads: its provider is let go, every view's host goes, telling its listeners, and every call answers as an unloaded Atlas's does. */
  readonly unload: () => void;
}

const TEMPLATES = Object.freeze([{ id: 'builtin:5e-2024-monster', name: '5E monster', builtIn: true }, { id: 7, name: 'No id' }, { id: 'ships', name: 'Ships', builtIn: false }].map((each) => Object.freeze(each)));

/** Atlas's built-in systems as `gameSystems.list` answers them: never none, and each with its kinds of statblock. */
const GAME_SYSTEMS = Object.freeze([
  Object.freeze({ id: 'builtin:5e', name: 'Fifth edition', builtIn: true, statblockRoles: Object.freeze([Object.freeze({ id: 'monster', name: 'Monster', templateId: 'builtin:5e-2024-monster' }), Object.freeze({ id: 'npc', name: 'NPC', templateId: 'builtin:5e-2024-monster' })]) }),
  Object.freeze({ id: 'builtin:generic', name: 'Generic', builtIn: true, statblockRoles: GENERIC_ROLES }),
]);

/** Where Atlas's ring lies over a picture handed to `libraryTokens.create`, in fractions of its side. */
const RING = Object.freeze({ opening: Object.freeze({ x: 0.5, y: 0.5, radius: 0.43 }), outer: Object.freeze({ x: 0.5, y: 0.5, radius: 0.5 }) });

const INERT_SHEET = Object.freeze({ update: () => undefined, destroy: () => undefined });

const unloaded = (): Promise<never> => Promise.reject(new Error('Atlas VTT has unloaded.'));

const TABS: readonly AssetManagerTabId[] = ['scenes', 'maps', 'encounters', 'tokens', 'party', 'books'];

/** What Atlas keeps on the vault's disk, which an Atlas loaded anew reads again: its books file and its collections. */
export interface AtlasDisk {
  readonly books: BooksFile;
  readonly collections: HeldCollection[];
}

export function atlasDisk(): AtlasDisk {
  return { books: booksFile(), collections: standInCollections() };
}

/**
 * Where the stand-in keeps its files (`disk`, its own by default) and where it awaits: `turn` in its books and
 * collections (a later task by default), `viewTurn` while Obsidian brings a tab forward (a microtask by default).
 */
export interface StandInOptions {
  readonly disk?: AtlasDisk;
  readonly turn?: Turn;
  readonly viewTurn?: (call: number) => Promise<void>;
  /** An Atlas older than `playerView` (`false`), which has none. */
  readonly playerView?: boolean;
  /** An Atlas older than `dice` (`false`), which has none. */
  readonly dice?: boolean;
  /** Whether a player window is open or a table online to show a picture to (`showImage`'s answer). */
  readonly audience?: boolean;
  /** An Atlas whose player view tells and takes back the handout shown (`true`, the default), or one before that. */
  readonly handout?: boolean;
  /** An Atlas whose library tokens take tags (`true`, the default), or one before them. */
  readonly tags?: boolean;
  /** An Atlas whose `assetManager.open` shows assets it is handed (`true`, the default), or one that opens a tab alone. */
  readonly show?: boolean;
}

/** Atlas's API 0.3 with the library a test of the importer's seam reads; `overlayHost` needs a DOM. */
export function atlasStandIn({ disk = atlasDisk(), turn = later, viewTurn, playerView = true, dice = true, audience = true, handout = true, tags = true, show = true }: StandInOptions = {}): AtlasStandIn {
  const handouts = standInHandout();
  const shown: ShownImage[] = [];
  const rolled: { readonly formula: string; readonly options?: DiceRollOptions }[] = [];
  const opened: (AssetManagerTabId | undefined)[] = [];
  const shows: (AssetManagerShow | undefined)[] = [];
  const closes = { count: 0 };
  const made: unknown[] = [];
  const library = standInLibrary(disk.collections);
  let running = true;
  const books = standInBooks(library, () => running, disk.books, turn);
  const views = standInViews(() => running, viewTurn);
  const tokens = standInTokens(library, made, () => running, tags);
  /** `call` while Atlas runs, what `gone` answers once it unloaded (Atlas's `whileRunning`). */
  const whileRunning = <A extends unknown[], R>(gone: () => R, call: (...args: A) => R) => (...args: A): R => (running ? call(...args) : gone());
  // Each dialog makes a collection of its own, named apart from those there, as Atlas's folder names are.
  const createWithDialog = async (): Promise<unknown> => {
    await Promise.all([library.read(), turn()]);
    if (!running) return null;
    const taken = new Set(library.collections().map((collection) => collection.id));
    let id = 'c2';
    for (let next = 2; taken.has(id); next++) id = `c2-${next}`;
    const created = Object.freeze({ id, name: id === 'c2' ? 'Deep dwellers' : `Deep dwellers ${id.slice(3)}`, systemId: null, statblockRoles: GENERIC_ROLES });
    library.add(created);
    return created;
  };
  const api: AtlasApi = Object.freeze({
    apiVersion: Object.freeze({ major: 0, minor: 3 }),
    atlasVersion: '0.24.0',
    appearance: Object.freeze({ addSetting: () => () => undefined }),
    tokens: Object.freeze({ addOverlay: () => () => undefined, list: () => [], cellSize: () => null, onChange: () => () => undefined, place: () => undefined }),
    statblocks: Object.freeze({
      templates: whileRunning(() => [], () => TEMPLATES),
      sheet: whileRunning(() => INERT_SHEET, () => ({ update: () => undefined, destroy: () => undefined })),
    }),
    gameSystems: Object.freeze({ list: whileRunning(() => [], () => GAME_SYSTEMS) }),
    collections: Object.freeze({
      list: whileRunning(() => [], library.collections),
      defaultId: whileRunning(() => null, library.defaultId),
      createWithDialog: whileRunning((): Promise<unknown> => Promise.resolve(null), createWithDialog),
    }),
    libraryTokens: Object.freeze({
      list: whileRunning(unloaded, tokens.list),
      create: whileRunning(unloaded, tokens.create),
      update: whileRunning(unloaded, tokens.update),
      remove: whileRunning(() => Promise.resolve(), tokens.remove),
      ring: () => RING,
    }),
    books: Object.freeze(books.api),
    assetManager: Object.freeze({
      // Without a book provider the asset manager has no Books tab, and opens where it was left, as for an id it has no tab of.
      open: whileRunning(() => undefined, (tab?: AssetManagerTabId, asked?: AssetManagerShow) => void (opened.push(!TABS.includes(tab as AssetManagerTabId) || (tab === 'books' && !books.books.provider()) ? undefined : tab), shows.push(show ? asked : undefined))),
      close: whileRunning(() => undefined, () => void closes.count++),
    }),
    views: Object.freeze(views.api),
    ...(playerView && {
      playerView: Object.freeze({
        showImage: whileRunning(unloaded, async (image: ArrayBuffer, name: string) => {
          if (!playerFormat(image)) throw new Error('Atlas playerView.showImage: the image is no PNG or WebP.');
          await turn();
          shown.push({ image, name });
          if (audience) handouts.set(true);
          return audience;
        }),
        ...(handout && { handoutShown: () => handouts.shown(), onHandoutChange: (listener: () => void) => handouts.subscribe(listener), takeBackHandout: () => handouts.set(false) }),
      }),
    }),
    ...(dice && {
      dice: Object.freeze({
        roll: whileRunning(() => false, (formula: string, options?: DiceRollOptions) => {
          if (!formula.trim()) return false;
          rolled.push(options !== undefined ? { formula, options } : { formula });
          return true;
        }),
        rolls: bookRolls,
      }),
    }),
  });
  return {
    api,
    books: books.books,
    shown,
    rolled,
    handout: handouts,
    opened,
    shows,
    closes,
    made,
    library,
    views,
    overlay: () => views.front()?.host() ?? null,
    modal: views.modal,
    setCornerBusy: (busy) => views.front()?.host()?.toggleAttribute('data-atlas-corner-busy', busy),
    closeView: () => views.close(),
    unload: () => {
      running = false;
      books.release();
      views.release();
    },
  };
}

