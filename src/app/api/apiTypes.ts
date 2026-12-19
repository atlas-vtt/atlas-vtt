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

/** A picture Atlas draws on one token, turned with the token's art. */
export interface TokenLayer {
  /** The picture's URL; a data URL keeps it offline. */
  readonly image: string;
  /** The picture's width in diameters of what `of` names: 1 fits it, more reaches past it. */
  readonly span: number;
  /** What sizes the picture: the token's ring (the default), or the disc its art fills. */
  readonly of?: 'ring' | 'art';
  /** True draws the picture in the token's ring colour, as Atlas tints its own ring: a white picture takes the colour whole. */
  readonly tint?: boolean;
  /** True draws the picture under the token's art; otherwise it lies over the ring. */
  readonly under?: boolean;
}

/** What a companion draws on one token. */
export interface TokenLook {
  /** Drawn in this order, the last on top; at most eight are drawn. */
  readonly layers: readonly TokenLayer[];
  /** True leaves out Atlas' own ring, for a companion that draws the token's ring itself. */
  readonly hideRing?: boolean;
  /**
   * How much of the ring's diameter the token's framed art fills, from 0.3 to 1, for a companion whose own ring is
   * wider or narrower than Atlas'. Unset, the art fills the disc inside Atlas' ring.
   */
  readonly artShare?: number;
}

/**
 * Says what to draw on `token`, or nothing for a token the companion leaves alone. `token` is a frozen copy of
 * the token as the map stores it, a companion's own fields on it included; its fields are Atlas' own and may
 * change while the API is 0.x. Atlas asks whenever it draws the token anew, a token being dragged included:
 * answer at once, from what is already at hand.
 *
 * Atlas also asks for a token's portrait away from the map (a roll, a statblock, the turn banner). A portrait
 * knows less than the map: `token` then holds only `imagePath`, `ringColor` and `showRing`, and `id` where the
 * portrait stands for one token on the map in front. A source that answers by those fields frames the token
 * alike everywhere; in a portrait nothing turns, and `span` past 1 may be cut off by what surrounds it.
 */
export type TokenLookSource = (token: Readonly<Record<string, unknown>>) => TokenLook | null | undefined;

/** A companion's hold on the look it added. */
export interface TokenLooks {
  /** Takes the look off every token. */
  readonly remove: Remove;
  /** Has Atlas ask again for every token, after what the source answers changed. */
  readonly refresh: () => void;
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
    /**
     * Draws on single tokens what `source` answers for each: on the map, in the player window, on a token being
     * placed and on one seen from the level above, and on the token's portrait beside rolls, on statblocks and in
     * the turn banner.
     */
    readonly addLook: (source: TokenLookSource) => TokenLooks;
    /** The tokens the GM sees on the map in front: on the level shown, none kept beside the map; empty where no map is open. */
    readonly list: () => readonly TokenHandle[];
    /** World pixels one grid cell spans, so a companion can work in cells; null without a map. */
    readonly cellSize: () => number | null;
    /** Calls `listener` whenever that map changes, including which map it is. */
    readonly onChange: (listener: () => void) => Remove;
    /** Moves tokens together, so several that moved at once arrive at once; a token `tokens` does not list stays where it is. */
    readonly place: (moves: readonly TokenMove[], options?: PlaceOptions) => void;
  };
}
