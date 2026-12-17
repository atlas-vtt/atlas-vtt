import type { CollectionSummary, CreatedToken, GameSystemSummary, LibraryTokenSummary, NewToken, TokenChange, TokenRing } from './apiLibraryTypes';
import type { SheetHandle, StatblockSheetProps, TemplateSummary } from './apiSheetTypes';

export type * from './apiLibraryTypes';
export type * from './apiSheetTypes';

export interface ApiVersion {
  readonly major: number;
  readonly minor: number;
}

/** Takes back what a call added: the setting, the overlay, the tab. Calling it again, or after Atlas unloaded, does nothing. */
export type Remove = () => void;

/** Fills `el`, a row of Appearance settings, while the panel shows it; what it returns runs when the panel goes. */
export type SettingMount = (el: HTMLElement) => (() => void) | void;

/** What a plugin's tab may ask of the asset manager that shows it. */
export interface AssetManagerTabWindow {
  /** Closes the asset manager, which lies over the whole window: before the tab opens a view, a modal or a file explorer. */
  readonly close: () => void;
}

/** A tab another plugin adds to the asset manager, after Atlas's own tabs; never in a window opened to choose a map. */
export interface AssetManagerTab {
  /** Stable and namespaced by the plugin (`'my-plugin:books'`): the asset manager remembers its last tab by it. */
  readonly id: string;
  /** The tab's name, already translated. */
  readonly label: string;
  /** A Lucide icon id, as Obsidian's `setIcon` takes it. */
  readonly icon: string;
  /**
   * Draws the tab into `host`, which fills the asset manager's content area, when the tab shows. What it returns runs
   * when the tab hides, is removed or the asset manager closes. A mount that throws leaves the tab saying so.
   */
  readonly mount: (host: HTMLElement, manager: AssetManagerTabWindow) => () => void;
}

/** The layer over one Atlas view where plugins put panels of their own. */
export interface ViewOverlayHost {
  /**
   * Fills the view above the map and Atlas's own panels and below Atlas's dialogs; takes no pointer events itself, its
   * children do. Map keys, map paste and map pointer tools never run for an event whose target is inside it. The same
   * element for every call on the same view; it carries the Atlas theme's variables.
   */
  readonly el: HTMLElement;
  /** Calls `listener` once, when the view closes and takes `el` with it. */
  readonly onGone: (listener: () => void) => Remove;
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

/** What Atlas VTT offers other plugins: `app.plugins.plugins['atlas-vtt'].api`. */
export interface AtlasApi {
  readonly apiVersion: ApiVersion;
  readonly atlasVersion: string;
  readonly appearance: {
    /** Adds a row to Appearance settings, beside the accent colour. */
    readonly addSetting: (mount: SettingMount) => Remove;
  };
  readonly tokens: {
    /** Draws `overlay` over every token on the map, in the player window too. */
    readonly addOverlay: (overlay: TokenOverlay) => Remove;
    /** The tokens the GM sees on the map in front: on the level shown, none kept beside the map; empty where no map is open. */
    readonly list: () => readonly TokenHandle[];
    /** World pixels one grid cell spans, so a companion can work in cells; null without a map. */
    readonly cellSize: () => number | null;
    /** Calls `listener` whenever that map changes, including which map it is. */
    readonly onChange: (listener: () => void) => Remove;
    /** Moves tokens together, so several that moved at once arrive at once; a token `tokens` does not list stays where it is. */
    readonly place: (moves: readonly TokenMove[], options?: PlaceOptions) => void;
  };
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
     * collection. Rejects input that is not a token, and a collection the library does not hold.
     */
    readonly create: (token: NewToken) => Promise<CreatedToken>;
    /**
     * Changes a library token in place: it keeps its id, so encounters keep it, and new art is written over its art file
     * as the token editor writes it, so maps that placed it and notes that name its picture show the new art. Resolves
     * with the token's id and art path, or null when no token has that id. Rejects input that is no change.
     */
    readonly update: (id: string, change: TokenChange) => Promise<CreatedToken | null>;
    /** Deletes library tokens with their art, as the asset manager's Delete does; ids that name no token are skipped. */
    readonly remove: (ids: readonly string[]) => Promise<void>;
    /** Where a token's ring lies over the picture it is made from, so a plugin can frame art to show whole inside it. */
    readonly ring: () => TokenRing;
  };
  readonly assetManager: {
    /** Adds a tab to the asset manager, after Atlas's own; an id another tab already has adds nothing. */
    readonly addTab: (tab: AssetManagerTab) => Remove;
    /** Opens the asset manager on a tab, Atlas's own or a plugin's by its id; where it was left without one or for an id no tab has. */
    readonly open: (tabId?: string) => void;
    /** Closes the asset manager where it is open. */
    readonly close: () => void;
  };
  readonly views: {
    /**
     * Brings an Atlas tab to the front (the active one where it is Atlas's, else Atlas's map, else a start page, opened
     * where none is) and gives the element Atlas lays over that view for plugins' own panels. Null where no tab could open.
     */
    readonly overlayHost: () => Promise<ViewOverlayHost | null>;
  };
}
