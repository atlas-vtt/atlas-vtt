export interface ApiVersion {
  readonly major: number;
  readonly minor: number;
}

/** Takes back what a call added: the setting, the overlay. Calling it again, or after Atlas unloaded, does nothing. */
export type Remove = () => void;

/** Fills `el`, a row of Appearance settings, while the panel shows it; what it returns runs when the panel goes. */
export type SettingMount = (el: HTMLElement) => (() => void) | void;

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

/** A place on the map, in world pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A rectangle of the map, by its centre and its size in world pixels. */
export interface ViewRect {
  readonly centerX: number;
  readonly centerY: number;
  readonly width: number;
  readonly height: number;
}

/** Where a view looks: the world point at its centre, and points per world pixel. */
export interface Camera {
  readonly centerX: number;
  readonly centerY: number;
  readonly scale: number;
}

/** How a move of the players' view is kept. */
export interface MoveOptions {
  /**
   * True while the view is still on its way: players are moved and the
   * frame is not kept, so a companion feeding a position many times a
   * second leaves no trail of saved frames. Call once more without it
   * to keep where it came to rest, as dropping the glass does.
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
  readonly view: {
    /**
     * The map area players see of the tab the GM has in front, in world
     * pixels; null where they see another scene, a held frame, or no
     * player window is open.
     *
     * This is what the player window covers, so a companion that knows
     * how large that window is on a table knows how world pixels
     * measure there — which is what TrueScale pins.
     */
    readonly playerFrame: () => ViewRect | null;
    /**
     * Moves what players see to a world point, leaving the GM's own
     * camera where it is: the glass, driven by a companion instead of
     * by the pointer. False, changing nothing, where players see
     * another scene or no window is open.
     */
    readonly movePlayers: (centre: Point, options?: MoveOptions) => boolean;
    /** Calls `listener` whenever the camera players see moves, by whatever moved it. */
    readonly onPlayerFrameChange: (listener: () => void) => Remove;
    /** Whether players see their screen at true scale now: TrueScale on, and that screen fitted. */
    readonly isTrueScale: () => boolean;
    /** Where the GM's own map view looks; null without one open. */
    readonly camera: () => Camera | null;
    /** Puts the GM's camera somewhere, which does not move what players see. */
    readonly showCamera: (camera: Camera) => boolean;
  };
}
