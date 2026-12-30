import type { CollectionSummary, CreatedMap, CreatedToken, GameSystemSummary, LibraryTokenSummary, NewMap, NewToken, TokenChange, TokenRing } from './apiLibraryTypes';
import type { SheetHandle, StatblockSheetProps, TemplateSummary } from './apiSheetTypes';
import type { BookProvider, BookSummary, BookUpsert } from './apiBookTypes';
import type { RingsApi } from './apiRingTypes';
import type { CompanionsApi } from './apiCompanionTypes';

export type * from './apiLibraryTypes';
export type * from './apiLookTypes';
export type * from './apiRingTypes';
export type * from './apiSheetTypes';
export type * from './apiBookTypes';
export type * from './apiCompanionTypes';

export interface ApiVersion {
  readonly major: number;
  readonly minor: number;
}

/** Takes back what a call added: the setting, the overlay. Calling it again, or after Atlas unloaded, does nothing. */
export type Remove = () => void;

/** Fills `el`, a row of Appearance settings, while the panel shows it; what it returns runs when the panel goes. */
export type SettingMount = (el: HTMLElement) => (() => void) | void;

/** A tab of the asset manager that `assetManager.open` can open on. */
export type AssetManagerTabId = 'scenes' | 'maps' | 'encounters' | 'tokens' | 'party' | 'books';

/** What `assetManager.open` shows as the manager opens, over the place it was left at. */
export interface AssetManagerShow {
  /**
   * Library assets (tokens, maps, encounters, scenes) by id: the manager shows the collection that holds the first one it
   * knows, with those of them in that collection selected and scrolled to, and no search or tag filter hiding them.
   * Ids it does not know are left out; with none it knows, it opens as without them.
   */
  readonly ids?: readonly string[];
  /** Text for the search field, as the GM would type it. */
  readonly search?: string;
}

/** How the token editor of `assetManager.editTokens` closed. */
export interface EditedTokens {
  /** Whether the GM saved: at least one of the tokens was stored. */
  readonly saved: boolean;
}

/** The layer over one Atlas view where plugins put panels of their own. */
export interface ViewOverlayHost {
  /**
   * Fills the view above the map and Atlas's own panels and below Atlas's dialogs; takes no pointer events itself, its
   * children do. Map keys, map paste and map pointer tools never run for an event whose target is inside it. The same
   * element for every call on the same view; it carries the Atlas theme's variables, and
   * `--atlas-overlay-corner-room`: the height from the view's bottom edge that Atlas's controls at its bottom left take
   * (online play's button), `0px` where there are none. It has the attribute `data-atlas-corner-busy` while a menu of
   * those controls is open.
   */
  readonly el: HTMLElement;
  /** Calls `listener` once, when the view closes and takes `el` with it. */
  readonly onGone: (listener: () => void) => Remove;
  /** While true, Atlas's view under the layer is inert (no focus, no presses), as under one of Atlas's own dialogs. False again, the view closing or Atlas unloading ends it. */
  readonly setModal: (modal: boolean) => void;
}

/** A picture Atlas draws over every token's ring, sized by the ring and turned with the token's art. */
export interface TokenOverlay {
  /** The picture's URL; a data URL keeps it offline. */
  readonly image: string;
  /** The picture's width in ring diameters: 1 fits the ring, more reaches past it. */
  readonly span: number;
}

/** A token on the map a companion can follow and move. */
export interface TokenHandle {
  readonly id: string;
  /** The nameplate's name; empty for a token that has none. */
  readonly name: string;
  /** World pixels, as tokens are stored. `cellSize` turns them into cells. */
  readonly x: number;
  readonly y: number;
  /** The library token it was placed from (`libraryTokens.list`), where it was placed from one. */
  readonly assetId?: string;
  /** The vault path of its picture. */
  readonly imagePath: string;
  /** Its live colour (Ring Color, `tokens.setColour`), `#rrggbb`; null for none. */
  readonly ringColour: string | null;
}

/** A row a companion adds to the menu of a token on the map. */
export interface TokenMenuItem {
  /** The row's words, in the user's language. */
  readonly title: string;
  /** An icon's id, as Obsidian's `setIcon` takes one. */
  readonly icon?: string;
  /**
   * Called when the GM chooses the row. `token` is the one the menu was opened on; `tokens` are those the row
   * acts on, as Atlas' own rows do: the selected tokens when `token` is one of them, otherwise `token` alone.
   */
  readonly onClick: (token: TokenHandle, tokens: readonly TokenHandle[]) => void;
}

/** Where a companion puts a token. */
export interface TokenMove {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

/** How a move is recorded. */
export interface PlaceOptions {
  /**
   * True while the token is still on its way: the move is applied but not
   * recorded, so a companion feeding a position many times a second neither
   * fills the undo history nor leaves a step per frame. Place once more
   * without it to record where the token came to rest. That one step holds
   * only the last move: undoing it puts the token back where the last moving
   * place left it, not where the moves began.
   */
  readonly moving?: boolean;
}

/** Options for `dice.roll`. */
export interface DiceRollOptions {
  /** Label shown on the roll card (for example, the book or creature name). */
  readonly label?: string;
  /** Subtitle or ability name shown on the roll card. */
  readonly abilityName?: string;
  /** Advantage or disadvantage override. */
  readonly advantage?: 'advantage' | 'disadvantage';
  /** The window document the roll came from, so a pop-out window shows the roll card when no map is visible there. */
  readonly document?: Document;
  /** A collection whose dice a bare bonus (`+6`) rolls with, where it has its own; else the dice it rolls with without one. */
  readonly collectionId?: string;
}

/** What Atlas VTT offers other plugins: `app.plugins.plugins['atlas-vtt'].api`. */
export interface AtlasApi {
  /** Stays 0.3 for the companions that take one exact version; `currentApi` says what the API offers. */
  readonly apiVersion: ApiVersion;
  readonly currentApi: ApiVersion;
  readonly atlasVersion: string;
  /** Since API 0.4. */
  readonly companions: CompanionsApi;
  readonly appearance: {
    /** Adds a row to Appearance settings, after Atlas's switches and above the colours; the welcome wizard shows it too. */
    readonly addSetting: (mount: SettingMount) => Remove;
  };
  readonly tokens: {
    /** Draws `overlay` over every token on the map, in the player window too. */
    readonly addOverlay: (overlay: TokenOverlay) => Remove;
    /** Adds a row to the menu of every token on the map, in the GM's window, after Atlas' own and before Delete. */
    readonly addMenuItem: (item: TokenMenuItem) => Remove;
    /** The tokens the GM sees on the map in front: on the level shown, none kept beside the map; empty where no map is open. */
    readonly list: () => readonly TokenHandle[];
    /** World pixels one grid cell spans, so a companion can work in cells; null without a map. */
    readonly cellSize: () => number | null;
    /** Calls `listener` whenever that map changes, including which map it is. */
    readonly onChange: (listener: () => void) => Remove;
    /** Moves tokens together, so several that moved at once arrive at once; a token `tokens` does not list stays where it is. */
    readonly place: (moves: readonly TokenMove[], options?: PlaceOptions) => void;
    /**
     * Gives the tokens `ids` names (on the map `list` reads) a live colour, as the token menu's Ring Color does, or takes it
     * away (`null`); `#rrggbb`. Players online see it at once. One undo step; ids it does not list are skipped.
     */
    readonly setColour: (ids: readonly string[], colour: string | null) => void;
  };
  /** The rings a token can wear, and the vault's own rings plugins add: the GM picks them in Atlas's ring panel. */
  readonly rings: RingsApi;
  readonly statblocks: {
    /** The library's templates, built-ins first, then the vault's by name; only built-ins until the library has read the vault. */
    readonly templates: () => readonly TemplateSummary[];
    /**
     * Draws a statblock into `host` as the panel beside a native statblock note draws it, with the same
     * classes and widths, and its values edited in place. What needs a note is left out: the card's
     * menu (editing, changing or copying the template, Properties), linking tokens and rests; the
     * art is chosen in Atlas's token panel and handed to the plugin (`art`).
     */
    readonly sheet: (host: HTMLElement, props: StatblockSheetProps) => SheetHandle;
  };
  readonly gameSystems: {
    /** The built-in game systems, then the user's by name; only built-ins until Atlas has opened the user's. */
    readonly list: () => readonly GameSystemSummary[];
  };
  readonly collections: {
    /** The library's collections, as the asset manager lists them; none until Atlas has read the library. */
    readonly list: () => readonly CollectionSummary[];
    /** The collection new content goes to when none is chosen; null until Atlas has read the library. */
    readonly defaultId: () => string | null;
    /** Opens Atlas's dialog for a new collection; resolves with the collection made, or null when it was closed. */
    readonly createWithDialog: () => Promise<CollectionSummary | null>;
  };
  /** Tokens of the library, as the asset manager's Tokens tab shows them; `tokens` are those on the map. */
  readonly libraryTokens: {
    /** The library tokens of a collection, in no set order. Rejects a collection the library does not hold. */
    readonly list: (collectionId: string) => Promise<readonly LibraryTokenSummary[]>;
    /**
     * Makes a library token as Atlas's token creator does: the art converted and cropped into the
     * ring, written to Atlas's assets folder with a thumbnail, and the token recorded in the
     * collection. With `whole` the GM can move all of the art in Edit token and let it come over the ring. Rejects input that is not a token, and a collection the library does not hold.
     */
    readonly create: (token: NewToken) => Promise<CreatedToken>;
    /**
     * Changes a library token in place: it keeps its id, so encounters keep it, and new art is written over its art file
     * as the token editor writes it, so maps that placed it and notes that name its picture show the new art. Resolves
     * with the token's id and art path, or null when no token has that id. Rejects input that is no change.
     */
    readonly update: (id: string, change: TokenChange) => Promise<CreatedToken | null>;
    /**
     * Deletes library tokens with the art no other token uses, without asking, and takes them out of encounters (one left
     * empty goes too). Copies on maps are not looked for. Ids that name no token are skipped.
     */
    readonly remove: (ids: readonly string[]) => Promise<void>;
    /** Where a token's ring lies over the picture it is made from, so a plugin can frame art to show whole inside it. */
    readonly ring: () => TokenRing;
  };
  /** Maps of the library, as the asset manager's Maps tab shows them. */
  readonly libraryMaps: {
    /**
     * Makes a library map as Atlas's map creator does: the image optimised and written to Atlas's assets folder with a
     * thumbnail, recorded in the collection, and optionally creates a scene on it (`createScene`). Rejects invalid
     * input and a collection the library does not hold.
     */
    readonly create: (map: NewMap) => Promise<CreatedMap>;
  };
  readonly books: {
    /** Registers the plugin that reads books; the Books tab shows while one is registered. */
    readonly setProvider: (provider: BookProvider) => Remove;
    /** Adds the provider's book to the library or changes it, keeping its tags and a name the user gave it. Rejects while no provider is registered. */
    readonly upsert: (book: BookUpsert) => Promise<void>;
    /** Removes one of the registered provider's books from the library; an id that names none of its books is skipped. Rejects while no provider is registered. */
    readonly remove: (id: string) => Promise<void>;
    /** The library's books, of every provider, once Atlas has read them: an empty list means the library holds none. */
    readonly list: () => Promise<readonly BookSummary[]>;
  };
  readonly assetManager: {
    /**
     * Opens the asset manager over the window on `tab`, or where it was left.
     * `show` names assets to show selected, or text for its search field.
     */
    readonly open: (tab?: AssetManagerTabId, show?: AssetManagerShow) => void;
    /**
     * Since API 0.5. Opens Atlas's token editor on the library tokens `ids` names, in that order and all selected, so a
     * ring, background or depth chosen there goes to all of them. It lies over everything in Atlas's window, plugins'
     * panels included, without the asset manager, and closing it leaves the GM where they were. Resolves once it has
     * closed. Ids that name no token are left out; with none left, or while such an editor is open already, nothing opens
     * and it resolves with `saved` false. Rejects what is no list of ids.
     */
    readonly editTokens: (ids: readonly string[]) => Promise<EditedTokens>;
    /** Closes the asset manager where it is open. */
    readonly close: () => void;
  };
  readonly playerView: {
    /**
     * Shows a picture to the players as Atlas's "Display on player view" shows an image of the vault: in the player
     * window and at an online table, as a handout the player window's bar takes back. The picture is PNG or WebP bytes,
     * kept in one file of Atlas's that `name` names, which the next picture shown replaces. Resolves with whether
     * players are shown a picture once Atlas's display has had it (the one before, where this one was refused): false where neither the player window nor an online
     * table is open (Atlas has said so to the GM), and then nothing of the call stays. Rejects bytes that are no PNG or
     * WebP, writing nothing.
     */
    readonly showImage: (image: ArrayBuffer, name: string) => Promise<boolean>;
    /**
     * Whether players are shown a handout now: a displayed image, in the player window or at an online table, or the
     * loot window. It is what the player window's bar reads to offer its take-back.
     */
    readonly handoutShown: () => boolean;
    /** Calls `listener` whenever `handoutShown` may answer differently. */
    readonly onHandoutChange: (listener: () => void) => Remove;
    /** Takes the handout back from the players, as the bar's button does. */
    readonly takeBackHandout: () => void;
  };
  readonly views: {
    /**
     * Brings an Atlas tab to the front (the active one where it is Atlas's, else Atlas's map, else a start page, opened
     * where none is) and gives the element Atlas lays over that view for plugins' own panels. Null where no tab could open.
     */
    readonly overlayHost: () => Promise<ViewOverlayHost | null>;
  };
  readonly dice: {
    /**
     * Rolls `formula` (for example `"2d6+3"` or `"1d20+5 adv"`) with Atlas's dice: into the dice log and 3D dice tray
     * of an open map on screen (else an open map), and shown at the top right of `options.document` (or the active
     * window) where no map on screen there shows it. Returns `false` if the formula is refused or nothing can roll it.
     */
    readonly roll: (formula: string, options?: DiceRollOptions) => boolean;
    /**
     * `text` in pieces, as Atlas reads rolls in statblock texts and notes: its words (`formula` null) and every roll
     * written in it with the formula `roll` takes for it (`"Hit: 2d6 + 3"` gives `"Hit: "` and `"2d6 + 3"` → `"2d6+3"`).
     * The pieces put together are `text`.
     */
    readonly rolls: (text: string) => readonly { readonly text: string; readonly formula: string | null }[];
  };
}
