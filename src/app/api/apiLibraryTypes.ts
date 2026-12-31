import type { LookInput, LookSummary } from './apiLookTypes';

/** A kind of statblock a game system writes ("Creature", "Hazard"), and the template it starts from. */
export interface StatblockRoleSummary {
  readonly id: string;
  /** In the system's words. */
  readonly name: string;
  /** A template of the library, as `statblocks.templates` names it. */
  readonly templateId: string;
}

/** A game system: built into Atlas, or one the user saved. */
export interface GameSystemSummary {
  readonly id: string;
  readonly name: string;
  readonly builtIn: boolean;
  /** Never empty: a system that names no kinds has the generic creature and NPC. */
  readonly statblockRoles: readonly StatblockRoleSummary[];
}

/** A collection of the library: where tokens go. */
export interface CollectionSummary {
  readonly id: string;
  readonly name: string;
  /** The game system it was set from, one `gameSystems.list` names; null for none. */
  readonly systemId: string | null;
  /** The kinds of statblock it writes: its own where its settings set them, else its system's; never empty. */
  readonly statblockRoles: readonly StatblockRoleSummary[];
}

/**
 * A square over a picture, all three in fractions of the picture's width: its left edge, its top edge (also by the width,
 * so 1 is the middle of a picture twice as tall as wide) and its side. It may reach past the picture's edges.
 */
export interface PictureSquare {
  readonly x: number;
  readonly y: number;
  readonly side: number;
}

/**
 * Since API 0.5. The whole art behind a token's square `image`, as Create tokens keeps it: Atlas draws this picture in
 * place of the square one, so in Edit token the GM can move and zoom all of it and let it come over the ring (Overflow).
 * Until then the ring cuts it.
 */
export interface WholeArt {
  /** The art's bytes, of any proportions: a still PNG, JPEG, WebP, GIF or BMP of at most `PICTURE_LIMITS.still` bytes. See-through art gets vellum behind it. */
  readonly image: ArrayBuffer;
  /**
   * The square of this picture that the token's `image` shows. Atlas lays the art so that it lies in the ring as `image`
   * alone would, by `libraryTokens.ring()`. A token holds art 3 token diameters long: of a longer
   * picture, what lies farthest from this square is cut off, and the rest lies where it did.
   */
  readonly frame: PictureSquare;
}

/** A library token to make. */
export interface NewToken {
  readonly collectionId: string;
  readonly name: string;
  /** The art's bytes: a PNG, JPEG, WebP, GIF or BMP. */
  readonly image: ArrayBuffer;
  /** Since API 0.5: the art `image` is a square of, for a still `image`. An older Atlas ignores it and makes the token from `image`. */
  readonly whole?: WholeArt;
  /** The statblock note the token links; the note need not exist yet, and nothing is written into it. */
  readonly statblockPath?: string;
  /**
   * The token's tags, as the asset manager's tag sidebar lists them: each trimmed and registered in the collection, an
   * empty one left out, one the collection has already in its spelling (case and spaces aside), and each once.
   */
  readonly tags?: readonly string[];
  /** Its ring and colour, which its placed tokens follow; left out, Atlas's default ring. See-through art in a ring gets vellum behind it, as in Create tokens. */
  readonly look?: LookInput;
  /**
   * Since API 0.5: what your plugin knows the token by, a text of at most 200 characters, best begun with your plugin's
   * id. It is kept with the token and listed with it, whatever the GM renames it to and wherever they move it, so a call
   * cut off before it answered can be told from one that made nothing. The GM never sees it. An older Atlas ignores it.
   */
  readonly key?: string;
  /** Since API 0.5: `true` makes the token a player character, as "Make player character" in the asset manager does: it stands under Players, and sees once placed on a map. An older Atlas ignores it. */
  readonly playerCharacter?: boolean;
}

/** A token for the token creator (`assetManager.createTokens`): what `libraryTokens.create` takes, but for the collection, which the GM chooses there. */
export type TokenForCreator = Omit<NewToken, 'collectionId'>;

/** A token the GM made in the token creator, as they left it there. */
export interface TokenMadeByGm extends CreatedToken {
  readonly name: string;
  readonly collectionId: string;
}

/** What to change on a library token; a field left out stays. */
export interface TokenChange {
  readonly name?: string;
  /**
   * New art's bytes (PNG, JPEG, WebP, GIF, BMP), converted and cropped into the ring as `create` does. Where the GM gives
   * the token other art while the call runs, theirs stays, and the call makes the rest of the change.
   */
  readonly image?: ArrayBuffer;
  /**
   * Since API 0.5: the art the new `image` is a square of; refused without `image`. It takes the place of the whole art the
   * token had. New art without it leaves the token no whole art.
   */
  readonly whole?: WholeArt;
  /** The statblock note the token links. Since API 0.5 `null` takes its link away; an older Atlas refuses it. Neither note is written. */
  readonly statblockPath?: string | null;
  /** Tags that replace the token's own, taken as `create` takes them; left out, the token keeps its tags. */
  readonly tags?: readonly string[];
  /**
   * Its ring and colour, as `LookInput` says; `null`: none of its own, so Atlas's default ring. Its placed tokens follow
   * them on every map, but for what was changed on a placed token itself.
   */
  readonly look?: LookInput | null;
  /**
   * Since API 0.5: `true` makes the token a player character, `false` no longer one. Tokens already on a map keep the
   * sight they have. An older Atlas ignores it beside other changes and refuses it alone: ask for API 0.5 first.
   */
  readonly playerCharacter?: boolean;
}

/** A library token made by `libraryTokens.create` or changed by `libraryTokens.update`. */
export interface CreatedToken {
  readonly id: string;
  /** The vault path of its art: a statblock note whose `image` names it shows the token's art. */
  readonly imagePath: string;
}

/** A library token as `libraryTokens.list` names it. */
export interface LibraryTokenSummary {
  readonly id: string;
  readonly name: string;
  /** The vault path of its art. */
  readonly imagePath: string;
  /** The statblock note it links, where it links one. */
  readonly statblockPath?: string;
  /** Its tags, by the names the asset manager shows. */
  readonly tags: readonly string[];
  /** Its own ring and colour, where it has one: its placed tokens follow them. */
  readonly look?: LookSummary;
  /** Since API 0.5: when it was last changed, in milliseconds since 1970; any change of it sets it, the GM's too. */
  readonly modifiedAt?: number;
  /** Since API 0.5: the key it was made with (`NewToken.key`), where it was made with one. */
  readonly key?: string;
  /** Since API 0.5: there, and `true`, for a player character. */
  readonly playerCharacter?: true;
}

/** A circle over a picture, in fractions of the picture's side from its top-left corner. */
export interface PictureCircle {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * Where the ring of a medium token at ring size 1 lies over a picture handed to `libraryTokens.create` or
 * `libraryTokens.update`: its art shows inside `opening` and nowhere else, and `outer` is the ring's outer edge.
 */
export interface TokenRing {
  readonly opening: PictureCircle;
  readonly outer: PictureCircle;
  /**
   * The ring's own picture, as a URL a page can draw: centred on `outer` and as wide, at its own proportions, it is the
   * ring Atlas draws on the map, in the colour of a token that has no ring colour of its own.
   */
  readonly picture: string;
}

/** A library map to make. */
export interface NewMap {
  readonly collectionId: string;
  readonly name: string;
  /** The map's bytes: a PNG, JPEG, WebP, GIF or BMP. */
  readonly image: ArrayBuffer;
  /** The map's tags, as the asset manager's tag sidebar lists them. */
  readonly tags?: readonly string[];
  /** Also creates an empty scene on this map in the same collection. */
  readonly createScene?: boolean;
}

/** A library map made by `libraryMaps.create`, with the scene made on it where asked. */
export interface CreatedMap {
  readonly id: string;
  /** The vault path of its stored map image. */
  readonly mapFilePath: string;
  readonly sceneId?: string;
  readonly scenePath?: string;
}
