import type { AssetKind, AssetRef } from '../../protocol/index.ts';
import { DESKTOP_BUDGETS } from '../../../platform/deviceBudgets';

/**
 * The order uploads go in (lower first), a first picture for everyone before polish for anyone: the
 * start of what sounds now (half a minute of it is a second of the uplink), the presented floor's map
 * (its pyramid's manifest and overview level), the art of tokens players see, the rest of what sounds
 * and the few tracks heard after it, the overviews of the floors a player
 * stands on, the presented map's finer levels, those floors' finer levels, then the shared scene's
 * other floors (overview, finer), then the video, handouts and texts, then the sounds of the moods
 * near at hand, then the tracks a long list comes to later and those of a mood that was stopped, then
 * the scenes open beside it, and last what only the players' saved books name (the notes their links lead to).
 */
export const ASSET_RANKS = { soundStart: -1, map: 0, art: 1, sound: 1.5, floorMap: 2, mapLevels: 3, floorLevels: 4, restMap: 5, restLevels: 6, video: 7, extra: 8, soundAhead: 8.3, soundLater: 8.5, staged: 9, saved: 9.5 } as const;

/**
 * What a state names, by when players hear it: what sounds now, the few tracks after it, and the rest,
 * a long list's later tracks and what is stopped or leaving. Each in the order it goes up.
 */
export interface PlayOrder<T = string> {
  readonly now: readonly T[];
  readonly next: readonly T[];
  readonly later: readonly T[];
}

/**
 * Who looks at a map: players on the presented floor, players standing on another floor, nobody (a
 * floor of the shared scene no player stands on), players in their book (the world map and the maps
 * it leads into), or nobody yet (a scene open beside the shared one).
 */
export type MapStanding = 'presented' | 'watched' | 'rest' | 'book' | 'staged';

/** Each standing's rank before and after its pyramid's overview level went. */
const STANDING_RANKS: Record<MapStanding, readonly [number, number]> = {
  presented: [ASSET_RANKS.map, ASSET_RANKS.mapLevels],
  watched: [ASSET_RANKS.floorMap, ASSET_RANKS.floorLevels],
  rest: [ASSET_RANKS.restMap, ASSET_RANKS.restLevels],
  // As the world map went when it went as one image: after the table's maps, art, sounds and video.
  book: [ASSET_RANKS.extra, ASSET_RANKS.extra],
  staged: [ASSET_RANKS.staged, ASSET_RANKS.staged],
};

/** A map pyramid's rank: by who looks at it, and whether its overview level went already. */
export const pyramidRank = (standing: MapStanding, pastOverview: boolean): number => STANDING_RANKS[standing][pastOverview ? 1 : 0];

/** The maps of the shared scene's floors (vault paths), by who looks at them. */
export interface FloorMaps {
  readonly presented: string | null;
  readonly watched: readonly string[];
  readonly rest: readonly string[];
}

/** What an asset is for: the kind the store keeps it as, and its place in the upload order. */
export interface AssetUse {
  readonly kind: AssetKind;
  readonly rank: number;
  /** The floor map (vault path) a map sent as one image is of: it then ranks by who looks at that floor. */
  readonly map?: string;
  /** The largest file of this use the store is offered, where it is less than its kind's cap: no page plays a larger one. */
  readonly maxBytes?: number;
}

export const ASSET_USES = {
  /** A shared scene's map image (an animated map's poster). */
  map: { kind: 'image', rank: ASSET_RANKS.map },
  /** The art of a token players see: on the map, in the initiative list, as a speaker in the log, on a sheet. */
  art: { kind: 'image', rank: ASSET_RANKS.art },
  /** The picture the fog shows where it covers: with the art, since players see it over all the map fog hides. */
  fogPicture: { kind: 'image', rank: ASSET_RANKS.art },
  /** What players see of the floors below theirs through its open parts, and where it is open: with the map it is seen through. */
  below: { kind: 'image', rank: ASSET_RANKS.floorMap },
  /** An explored memory too large to go inline: after the map, since a newer one may replace it every few seconds. */
  explored: { kind: 'image', rank: ASSET_RANKS.mapLevels },
  /** An animated map's video. */
  video: { kind: 'video', rank: ASSET_RANKS.video },
  /** A token video players play in its still's place: as large as Atlas plays one at most, on a desktop. */
  tokenVideo: { kind: 'video', rank: ASSET_RANKS.video, maxBytes: DESKTOP_BUDGETS.tokenVideoBytes },
  /** An image shown over the map, the world map, an image of a quest or a found note. */
  image: { kind: 'image', rank: ASSET_RANKS.extra },
  /** A quest's, a sheet's or a found note's whole text. */
  text: { kind: 'text', rank: ASSET_RANKS.extra },
  /** A sound of a mood near at hand that does not play: after all that players look at or hear now. */
  audio: { kind: 'audio', rank: ASSET_RANKS.soundAhead },
  /** A sound of a mood nobody asked for yet, or of what plays until its place is known: after everything else. */
  stagedAudio: { kind: 'audio', rank: ASSET_RANKS.staged },
} as const satisfies Record<string, AssetUse>;

/** How the files only players' saved books name are stored: as `stored` stores them, after everything the running table needs. */
export function storedLast(stored: AssetStoring): AssetStoring {
  const last = (use: AssetUse): AssetUse => ({ ...use, rank: ASSET_RANKS.saved });
  return {
    refOf: (bytes, mime, use, path) => stored.refOf(bytes, mime, last(use), path),
    fileRef: (path, mime, use) => stored.fileRef(path, mime, last(use)),
    mapRef: (bytes, mime, path) => stored.mapRef(bytes, mime, path, 'staged'),
    release: (ref) => stored.release(ref),
  };
}

/** An asset named by its content before it is stored: its hash, size and type, without the id players fetch it by. */
export type HashedRef = Pick<AssetRef, 'hash' | 'size' | 'mime'>;

/**
 * How a share hands players an asset the store keeps for them: the reference with the id it is
 * stored under, after which the asset is offered and uploaded; null where the store cannot take it
 * (the GM is not signed in, it is past its kind's cap, the store refused it): players are then not
 * shown it.
 */
export interface AssetStoring {
  /**
   * The reference of bytes read or made here. `path`: the vault file these bytes are exactly, read
   * again for the upload instead of being kept in memory.
   */
  refOf(bytes: Uint8Array<ArrayBuffer>, mime: string, use: AssetUse, path?: string): Promise<AssetRef | null>;
  /** The reference of a vault file without keeping its bytes (an animated map's video); null where it cannot be read. */
  fileRef(path: string, mime: string, use: AssetUse): Promise<AssetRef | null>;
  /**
   * The reference of a map image at `path` (these `bytes`): its tile pyramid (`tiles: true`) where this
   * device can build one pages can draw, else the image, as `refOf` hands it. `standing`: who looks at
   * it where it is no floor of the shared scene, the presented scene's map unless it is a map of the
   * book (`book`), which then goes as an image of the book where it goes as one.
   */
  mapRef(bytes: Uint8Array<ArrayBuffer>, mime: string, path: string, standing?: MapStanding): Promise<AssetRef | null>;
  /** Players hold a reference no more (one a newer one replaced): it need not go up, and its share is named no more. */
  release(ref: AssetRef): void;
  /**
   * Who looks at which floor's map now (the floors players stand on changed, or the presented one):
   * the maps' pyramids are ranked by it, and the floors nobody stands on are offered after them.
   */
  floorMaps?(maps: FloorMaps): void;
}
