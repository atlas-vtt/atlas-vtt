import { isCount, parseAsset, parseAssetProgress, parseVideoAsset, type AssetProgress, type AssetRef } from './asset.ts';
import { isBookType, isPlayerBookType, parseBookCover, parseBookParts, parseBookMessage, parseBookTokenMessage, parsePlayerBookMessage, type BookMessage, type BookTokenMessage, type PlayerBookCover, type PlayerBookMessage, type PlayerBookParts } from './book.ts';
import { isNoteLinkType, parseNoteAsk, parseNoteLinkMessage, type NoteLinkMessage, type PlayerNoteAsk } from './bookLinks.ts';
import { parseSignFound, type PlayerSignFound } from './bookLevels.ts';
import { parseBookRestMessage, type BookRestMessage } from './bookRest.ts';
import { parseBump, parseDoorAnswer, parseDoorAsk, type DoorAnswer, type PlayerBump, type PlayerDoorAsk } from './doors.ts';
import { isDeltaOf, parseDelta, parseSeq, type DeltaMessage, type DeltaOf } from './delta.ts';
import { parseFloor, type SharedFloor } from './floor.ts';
import { parseGmScreenWire, type SealedFrame, type SealOpen } from './gmScreenWire.ts';
import type { SharedFog, SharedFogEdge, SharedFogLook } from './fog.ts';
import { parseImageMessage, type ImageMessage } from './image.ts';
import type { SharedInitiative } from './initiative.ts';
import type { SharedLightingScene, SharedSight } from './lighting.ts';
import type { SharedLiquid } from './liquids.ts';
import type { SharedWeather } from './weather.ts';
import type { LiveMessage } from './live.ts';
import type { LogMessage, PlayerLogMessage } from './log.ts';
import { isPlayerLogType, parseLogMessage, parsePlayerLog } from './logParse.ts';
import { parseLogPost, type PlayerLogPost } from './logPost.ts';
import { parsePlayerRoll, parseRoll, parseRollDice, parseRollRefused, type PlayerRoll, type RollMessage, type RollRefused, type SharedRollDice } from './dice.ts';
import type { SharedAnnotations } from './annotations.ts';
import { isPlayerDrawType, type DrawMine, type DrawRefused, type PlayerDrawMessage } from './draw.ts';
import { parseDrawMine, parseDrawRefused, parsePlayerDraw } from './drawParse.ts';
import { parsePinFound, type PlayerPinFound, type SensedMark, type SharedDoor, type SharedGrid, type SharedPin } from './mapLayers.ts';
import { parseMapPlacement, type SharedMapPlacement } from './mapPlacement.ts';
import { parseMarks, parsePlayerKept, parsePlayerMark, type MarksMessage, type PlayerCursor, type PlayerLaser, type PlayerMeasure, type PlayerMeasureDrop, type PlayerMeasureKeep } from './marks.ts';
import { isRecord } from './shape.ts';
import { MAX_SCENE_ID, parseDragCancel, parseMoveRefused, parsePlayerFollow, parsePlayerMove, parsePlayerTurn, parseSnapGrid, parseTurnRefused, type MoveRefused, type PlayerDrag, type PlayerDragCancel, type PlayerFollow, type PlayerMove, type PlayerTurn, type SnapGrid, type TurnRefused } from './moves.ts';
import { parseRules, type RulesMessage } from './rules.ts';
import { parseTableDice, parseTableMode, type TableDiceMessage, type TableModeMessage } from './tableMode.ts';
import { isSceneId, parseSceneInput } from './sceneInput.ts';
import { parsePlayerSoundState, parseSoundMessage, parseSoundPrepare, type PlayerSoundState, type SoundMessage, type SoundPrepare } from './sound.ts';
import { MAX_TOKEN_SIZE, MAX_TOKENS, parseTokens, TOKEN_ID_PATTERN, type SharedToken } from './tokens.ts';
import type { SharedWidgetBar } from './widgets.ts';

export { EXPLORED_INLINE_BYTES, MAX_EXPLORED_SERIAL } from './sceneInput.ts';

/** What the players see of the shared scene; null while nothing is shared. A scene with a map may say where it lies (`SharedMapPlacement`). */
export interface SharedScene extends SharedMapPlacement {
  /** Random per shared scene, so a client can tell a new scene from a resend. */
  readonly id: string;
  /** The map image, drawn at its natural size at (0, 0) unless `stretch` or `fit` say otherwise; null for a scene without one. */
  readonly map: AssetRef | null;
  /**
   * The scene is lit: players see only what the lighting shows them, worked out from the `lighting`
   * and `sight` messages, and nothing until it can be (never the map unlit).
   */
  readonly lit: boolean;
  /** Which floor of a map with several this scene is; none for a map of one floor (and from an older GM). */
  readonly floor?: SharedFloor;
  /**
   * An animated map's video, fetched from the asset host like the map, which stays its poster: a page that plays
   * it shows the poster until it plays and where it cannot. Added later: an older page shows the poster.
   */
  readonly video?: AssetRef;
}

/** Bytes of a message's JSON per part (`part`): their base64 is exactly 256 KiB. */
export const PART_BYTES = 192 * 1024;
/** Parts of one message a client puts together: at most this many, each of at most `PART_BYTES`. */
export const MAX_PARTS = 64;

/** The first GM level whose explored memories carry the GM's count of removals (`serial`): an older GM's always replace the players'. */
export const EXPLORED_MERGE_GM_LEVEL = 10;

export type GmMessage =
  | { readonly t: 'scene'; readonly scene: SharedScene | null }
  /**
   * Every token the players see in the scene `scene`, in drawing order (the last lies on top), the
   * grid's cell size the tokens are sized by (`cell`, world pixels), and the grid a player's own token
   * snaps to when dropped (null: it does not snap). `seq` numbers it for the deltas that follow (`DeltaMessage`).
   */
  | { readonly t: 'tokens'; readonly scene: string; readonly seq?: number; readonly tokens: readonly SharedToken[]; readonly cell: number; readonly snap: SnapGrid | null }
  /**
   * Sent to one player: the ids of the tokens in scene `scene`'s list that are theirs, and of their
   * combatants beside the map (`SharedCombatant.beside`; an older GM names none), and by id the dice a
   * roll for one of them is made with where they are not the scene's (`SharedRules.dice`: its
   * character's template names a set of its own). Added later: an older GM names no dice.
   */
  | { readonly t: 'mine'; readonly scene: string; readonly tokens: readonly string[]; readonly dice?: Readonly<Record<string, SharedRollDice>> }
  /** How far the GM's uploads to the asset store have come. */
  | AssetProgress
  /**
   * The committed fog of the scene `scene`; `seq` numbers it for the deltas that follow. `edge` is
   * how the GM's fog edge looks; added later: without it the fog's edge is hard. `look` is the picture
   * the fog shows where it covers; added later: without it the fog is plain.
   */
  | { readonly t: 'fog'; readonly scene: string; readonly seq?: number; readonly fog: SharedFog; readonly edge?: SharedFogEdge; readonly look?: SharedFogLook }
  | ({ readonly t: 'lighting'; readonly scene: string } & SharedLightingScene)
  | ({ readonly t: 'sight'; readonly scene: string; readonly seq?: number } & SharedSight)
  /** The change from the last `tokens`, `sight` or `fog` message to the next. */
  | DeltaMessage
  /** Where the tokens being dragged are now: the fast lane beside the token list, the latest wins. */
  | LiveMessage
  /**
   * The explored memory the GM last saved, a PNG: inline as base64 (`png`, at most
   * `EXPLORED_INLINE_BYTES`), else stored and fetched by its id like any image (`mask`); at most one
   * of the two, and neither is none. `serial` counts the times the GM took memory away from the floor
   * (forgot, erased or undid by hand, switched the memory off, restored a snapshot) and never goes
   * back: a player whose last memory taken in had another replaces theirs with this one; with the
   * same, they keep what they have seen since and add this one, which may be older. Added later (level 10).
   */
  | { readonly t: 'explored'; readonly scene: string; readonly png?: string; readonly mask?: AssetRef; readonly serial?: number }
  /**
   * One piece of a message too large for one frame: `data` is base64 of its JSON text's UTF-8
   * bytes; the pieces of one `id` joined in `index` order are that text.
   */
  | { readonly t: 'part'; readonly id: string; readonly index: number; readonly count: number; readonly data: string }
  /** The water, lava and acid that move on the map of scene `scene`, in drawing order. Added later: an older page shows the still map. */
  | { readonly t: 'liquids'; readonly scene: string; readonly liquids: readonly SharedLiquid[] }
  /** The weather over scene `scene`, null for none. Added later: an older page shows none. */
  | { readonly t: 'weather'; readonly scene: string; readonly weather: SharedWeather | null }
  /** The grid as the players' picture draws it in scene `scene`; null when it shows none. */
  | { readonly t: 'grid'; readonly scene: string; readonly grid: SharedGrid | null }
  /** The badges of the doors the players see now (a lit scene only). */
  | { readonly t: 'doors'; readonly scene: string; readonly doors: readonly SharedDoor[] }
  /** The tokens the players only sense now, as outlines (a lit scene only). */
  | { readonly t: 'sensed'; readonly scene: string; readonly tokens: readonly SensedMark[] }
  /** The readable pins where the players see the map now. */
  | { readonly t: 'pins'; readonly scene: string; readonly pins: readonly SharedPin[] }
  /**
   * The drawings and texts on the map, but those committed fog covers whole. `rev` numbers the
   * message among those of its scene (added later), so a player can be told which of its entries
   * are theirs (`draw-mine`).
   */
  | ({ readonly t: 'annotations'; readonly scene: string; readonly rev?: number } & SharedAnnotations)
  /** Which of the scene's drawings and texts are one player's own, and that a request of theirs was not taken. Added later (level 14). */
  | DrawMine
  | DrawRefused
  /** The players' initiative list; null while it is not shown. */
  | { readonly t: 'initiative'; readonly scene: string; readonly list: SharedInitiative | null }
  /** The widgets players see, as Atlas's player window shows them; null while it shows none. */
  | { readonly t: 'widgets'; readonly scene: string; readonly bar: SharedWidgetBar | null }
  | MoveRefused
  /** The GM did not take a player's turn of a token. Added later. */
  | TurnRefused
  /** The GM's answer to a player's ask to open a door. Added later. */
  | DoorAnswer
  /** What the player's own tools (measure, laser) work by in scene `scene`. */
  | RulesMessage
  /** How the table plays, and whether the GM hid the map or paused play. It belongs to the table, not to a scene. */
  | TableModeMessage | TableDiceMessage
  | RollMessage
  | RollRefused
  | MarksMessage
  /** The table's log: chat, rolls, who came and went. It belongs to the table, not to a scene. */
  | LogMessage
  | ImageMessage
  /** The table's sound, and what may be asked for next. They belong to the table, not to a scene. */
  | SoundMessage
  | SoundPrepare
  /** A player's own pages besides the table: character, items, notes, pins. It belongs to the table, not to a scene. */
  | BookMessage | NoteLinkMessage
  /** The opening of a GM screen's channel to one of the GM's devices, and its sealed frames: never sent to a table's players. */
  | SealOpen
  | SealedFrame;

/** A player whose `tokens`, `sight` or `fog` messages no longer follow on (a delta it cannot apply) asks for the whole message. */
export interface PlayerResync {
  readonly t: 'resync';
  readonly scene: string;
  readonly of: DeltaOf;
}

export type PlayerMessage = PlayerResync | PlayerMove | PlayerDrag | PlayerDragCancel | PlayerFollow | PlayerTurn | PlayerRoll | PlayerLaser | PlayerMeasure | PlayerMeasureKeep | PlayerMeasureDrop | PlayerCursor | PlayerLogMessage | PlayerBookMessage | PlayerBookParts | PlayerBookCover | BookTokenMessage | BookRestMessage | PlayerPinFound | PlayerSignFound | PlayerSoundState | PlayerDrawMessage | PlayerDoorAsk | PlayerBump | PlayerNoteAsk | PlayerLogPost;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const isBase64Part = (value: unknown): value is string => typeof value === 'string' && value.length <= (PART_BYTES / 3) * 4 && BASE64.test(value);

/** A scene's floor where it is given and well formed; a malformed one is left out, so the scene still shows. */
function sceneExtras(value: Record<string, unknown>): Pick<SharedScene, 'floor'> {
  const floor = parseFloor(value.floor);
  return floor !== undefined ? { floor } : {};
}

/** An animated map's video where it is given and well formed; a malformed one is left out, so the poster still shows. */
function sceneVideo(value: Record<string, unknown>): Pick<SharedScene, 'video'> {
  const video = parseVideoAsset(value.video);
  return video !== null ? { video } : {};
}

function parseScene(value: unknown): SharedScene | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || !isSceneId(value.id) || typeof value.lit !== 'boolean') return undefined;
  if (value.map === null) return { id: value.id, map: null, lit: value.lit, ...sceneExtras(value) };
  const map = parseAsset(value.map);
  return map === null ? undefined : { id: value.id, map, lit: value.lit, ...sceneExtras(value), ...parseMapPlacement(value), ...sceneVideo(value) };
}

/** The dice of a player's tokens by id, only for tokens of `tokens`; entries that do not parse are left out, and so is a malformed whole. */
function parseTokenDice(value: unknown, tokens: readonly string[]): Readonly<Record<string, SharedRollDice>> | undefined {
  if (!isRecord(value) || Object.keys(value).length > MAX_TOKENS) return undefined;
  const entries = tokens.flatMap((id) => {
    const dice = Object.hasOwn(value, id) ? parseRollDice(value[id]) : undefined;
    return dice === undefined ? [] : [[id, dice] as const];
  });
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

/** A GM message as the client reads it, or null for anything malformed. */
export function parseGmMessage(value: unknown): GmMessage | null {
  if (!isRecord(value)) return null;
  switch (value.t) {
    case 'scene': {
      const scene = parseScene(value.scene);
      return scene === undefined ? null : { t: 'scene', scene };
    }
    case 'tokens': {
      if (!isSceneId(value.scene)) return null;
      const tokens = parseTokens(value.tokens);
      const snap = parseSnapGrid(value.snap);
      const seq = parseSeq(value.seq);
      const { cell } = value;
      if (tokens === null || snap === undefined || seq === null || typeof cell !== 'number' || !Number.isFinite(cell) || !(cell > 0) || cell > MAX_TOKEN_SIZE) return null;
      return { t: 'tokens', scene: value.scene, ...(seq !== undefined && { seq }), tokens, cell, snap };
    }
    case 'mine': {
      if (typeof value.scene !== 'string' || value.scene.length > MAX_SCENE_ID || !Array.isArray(value.tokens) || value.tokens.length > MAX_TOKENS) return null;
      const tokens = value.tokens.filter((id): id is string => typeof id === 'string' && TOKEN_ID_PATTERN.test(id));
      if (tokens.length !== value.tokens.length) return null;
      const dice = parseTokenDice(value.dice, tokens);
      return { t: 'mine', scene: value.scene, tokens, ...(dice !== undefined && { dice }) };
    }
    case 'asset-progress':
      return parseAssetProgress(value);
    case 'part':
      if (!isSceneId(value.id) || !isCount(value.count, MAX_PARTS) || value.count < 1 || !isCount(value.index, value.count - 1) || !isBase64Part(value.data)) return null;
      return { t: 'part', id: value.id, index: value.index, count: value.count, data: value.data };
    case 'move-refused':
      return parseMoveRefused(value);
    case 'turn-refused':
      return parseTurnRefused(value);
    case 'door-answer':
      return parseDoorAnswer(value);
    case 'rules':
      return parseRules(value);
    case 'table-mode':
    case 'table-dice':
      return value.t === 'table-mode' ? parseTableMode(value) : parseTableDice(value);
    case 'roll':
      return parseRoll(value);
    case 'roll-refused':
      return parseRollRefused(value);
    case 'marks':
      return parseMarks(value);
    case 'delta':
      return parseDelta(value);
    case 'draw-mine':
      return parseDrawMine(value);
    case 'draw-refused':
      return parseDrawRefused(value);
    case 'log':
    case 'log-entry':
    case 'log-remove':
    case 'chat-refused':
    case 'people':
      return parseLogMessage(value);
    case 'shown-image':
      return parseImageMessage(value);
    case 'sound':
      return parseSoundMessage(value);
    case 'sound-prepare':
      return parseSoundPrepare(value);
    case 'seal-open':
    case 'sealed':
      return parseGmScreenWire(value);
    default:
      if (isBookType(value.t)) return parseBookMessage(value);
      if (isNoteLinkType(value.t)) return parseNoteLinkMessage(value);
      return isSceneId(value.scene) ? parseSceneInput(value, value.scene) : null;
  }
}

/** A player message as the GM reads it, or null for anything malformed. */
export function parsePlayerMessage(value: unknown): PlayerMessage | null {
  if (!isRecord(value)) return null;
  if (value.t === 'move' || value.t === 'drag') return parsePlayerMove(value, value.t);
  if (value.t === 'drag-cancel') return parseDragCancel(value);
  if (value.t === 'follow') return parsePlayerFollow(value);
  if (value.t === 'turn') return parsePlayerTurn(value);
  if (value.t === 'door-ask') return parseDoorAsk(value);
  if (value.t === 'bump') return parseBump(value);
  if (value.t === 'pin-found') return parsePinFound(value, isSceneId);
  if (value.t === 'sign-found') return parseSignFound(value);
  if (value.t === 'roll') return parsePlayerRoll(value);
  if (value.t === 'laser' || value.t === 'measure' || value.t === 'cursor') return parsePlayerMark(value);
  if (value.t === 'measure-keep' || value.t === 'measure-drop') return parsePlayerKept(value);
  if (isPlayerDrawType(value.t)) return parsePlayerDraw(value);
  if (isPlayerLogType(value.t)) return parsePlayerLog(value);
  if (isPlayerBookType(value.t)) return parsePlayerBookMessage(value);
  if (value.t === 'book-token') return parseBookTokenMessage(value);
  if (value.t === 'book-rest') return parseBookRestMessage(value);
  if (value.t === 'book-parts') return parseBookParts(value);
  if (value.t === 'book-cover') return parseBookCover(value);
  if (value.t === 'note-ask') return parseNoteAsk(value);
  if (value.t === 'log-post') return parseLogPost(value);
  if (value.t === 'sound-state') return parsePlayerSoundState(value);
  if (value.t === 'resync') return isSceneId(value.scene) && isDeltaOf(value.of) ? { t: 'resync', scene: value.scene, of: value.of } : null;
  return null;
}
