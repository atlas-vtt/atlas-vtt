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

/** A library token to make. */
export interface NewToken {
  readonly collectionId: string;
  readonly name: string;
  /** The art's bytes: a PNG, JPEG, WebP, GIF or BMP. */
  readonly image: ArrayBuffer;
  /** The statblock note the token links; the note need not exist yet, and nothing is written into it. */
  readonly statblockPath?: string;
  /**
   * The token's tags, as the asset manager's tag sidebar lists them: each trimmed and registered in the collection, an
   * empty one left out, one the collection has already in its spelling (case and spaces aside), and each once.
   */
  readonly tags?: readonly string[];
  /** Its ring and appearance, which its placed tokens follow; pictures in it are written into Atlas's assets folder. */
  readonly look?: LookInput;
  /** Its footprint, one of `TOKEN_SIZES`; left out, medium. */
  readonly size?: number;
}

/** The footprints a token can have, as Atlas stores them: tiny, small, medium, large, huge, gargantuan. */
export const TOKEN_SIZES: readonly number[] = [0.75, 0.875, 1, 1.5, 2, 2.5];

/** What to change on a library token; a field left out stays. */
export interface TokenChange {
  readonly name?: string;
  /** New art's bytes (PNG, JPEG, WebP, GIF, BMP), converted and cropped into the ring as `create` does. */
  readonly image?: ArrayBuffer;
  /** The statblock note the token links. */
  readonly statblockPath?: string;
  /** Tags that replace the token's own, taken as `create` takes them; left out, the token keeps its tags. */
  readonly tags?: readonly string[];
  /**
   * Laid over the token's look as `LookInput` says (`null`: no look of its own, Atlas's default). Its placed tokens follow
   * it on every map, but for what was changed on a placed token itself.
   */
  readonly look?: LookInput | null;
  /** Its footprint, one of `TOKEN_SIZES`; tokens placed before keep theirs. */
  readonly size?: number;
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
  /** Its look as stored, where it has one: its placed tokens follow it. */
  readonly look?: LookSummary;
  /** Its footprint (`TOKEN_SIZES`), where it is not medium. */
  readonly size?: number;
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
   * The ring's own picture, as a URL a page can draw: laid over the square around `outer` it is the ring Atlas draws on
   * the map, in the colour of a token that has no ring colour of its own.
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
