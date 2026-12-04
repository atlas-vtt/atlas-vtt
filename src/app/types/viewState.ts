import type { TokenEntity, Character, NotePin, TextElement, DrawingStroke } from '../types';
import type { FogOperation } from './fogTypes';
import type { WallSegment } from './wallTypes';
import type { LightSource, LightZone, SceneLighting } from './lightingTypes';
import type { AudioSource } from './audioTypes';
import type { WidgetSettings } from './widgetTypes';
import type { InitiativeState } from './initiativeTypes';
import type { DiceRollResult } from './diceTypes';
import type { CameraState, GridState } from './gridTypes';
import type { ViewUIState } from './viewUIState';
import type { PartyValues } from './partyTypes';
import type { LevelAlignment, LevelLink, LevelSurface, SceneLevel } from './sceneLevelTypes';
import type { LiquidSurface } from './liquidTypes';
import type { MapFeature } from './mapFeatureTypes';
import type { KeptMeasure } from '../measure/measureTypes';
import type { TurnMove } from '../measure/turnMoves';
import type { SavedPlayerFrame } from './playerCamera';
import type { SceneSound } from '../sound/soundTypes';
import type { FogLook } from '../fog/fogLook';
import type { SceneWeather } from '../lighting/sceneWeather';

/** Data read from a map view, independent of the store and persistence services. */
export interface ViewState extends ViewUIState {

  // --- Non-persisted fields ---
  // Current map file path (for persistence)
  mapPath: string | null;

  // Per-store persistence control
  persistenceEnabled: boolean;

  /**
   * Whether the store holds the scene at `mapPath` as it was loaded. It does not while
   * a scene loads or after loading failed, and is then never saved to the scene's file.
   */
  mapLoaded: boolean;

  // Loading state
  isMapLoading: boolean;
  mapLoadingProgress?: number;
  mapLoadingMessage?: string;

  // --- Persisted fields ---
  // Schema identifier and version for migrations
  schema: 'atlas-vtt';
  version: number;

  // Map background image path
  background: string | null;

  /**
   * The scene's levels (floors), bottom first; absent for a scene with one level. Objects stay in
   * the flat `objects` with their level tag; what a view shows of them is `levelObjects`. The first
   * level's background is `background`: read a level's with `levelBackground`. Saved with the map,
   * never undo-tracked, like `lighting`.
   */
  levels?: SceneLevel[] | undefined;
  /**
   * How each level's image is fitted to the scene's grid, by level id (`levelImagePlacement`); in a
   * file each level carries its own. Undo-tracked level by level, unlike `levels`.
   */
  levelAlignments?: Record<string, LevelAlignment> | undefined;

  // Grid configuration
  grid: GridState | null;

  // Object collections by type
  objects: {
    tokens: Record<string, TokenEntity>;
    fog: Record<string, FogOperation>;
    pins: Record<string, NotePin>;
    texts: Record<string, TextElement>;
    drawings: Record<string, DrawingStroke>;
    walls: Record<string, WallSegment>;
    lights: Record<string, LightSource>;
    audios: Record<string, AudioSource>;
    /** Areas with ambient light of their own, in the order they were drawn; absent until the first is. Read with `lightZoneList`. */
    lightZones?: Record<string, LightZone>;
    /** Stairs and other areas that take a token to another level; absent until the first is drawn. Read with `levelLinkList`. */
    levelLinks?: Record<string, LevelLink>;
    /** Openings to the levels below, and floor over them; absent until the first is drawn. Read with `levelSurfaceList`. */
    levelSurfaces?: Record<string, LevelSurface>;
    /** Named areas the GM reads on hover, some difficult terrain or cover; absent until the first is added. Read with `mapFeatureList`. */
    mapFeatures?: Record<string, MapFeature>;
    /** Water, lava and acid that move while maps are animated; absent until the first is added. Read with `liquidList`. */
    liquids?: Record<string, LiquidSurface>;
    /** Measurements that stay on the map; absent until the first is kept. Read with `measureList`. */
    measures?: Record<string, KeptMeasure>;
  };

  camera: CameraState;

  /** Dynamic lighting of the scene; saved with the map, never undo-tracked. */
  lighting: SceneLighting;
  /** Frames the GM saved for the players' TV, numbered in this order; saved with the map, never undo-tracked. */
  playerFrames: SavedPlayerFrame[];
  /** The moods this scene links to; saved with the map, never undo-tracked. */
  sound: SceneSound | null;
  /** What the fog looks like where it covers; saved with the map, never undo-tracked. */
  fogLook: FogLook;
  /** The weather over the scene, null for none; saved with the map, never undo-tracked. Read with `readSceneWeather`. */
  weather: SceneWeather | null;
  /** What the players' tokens have explored, as a PNG data URL; saved with the map, never undo-tracked. */
  exploredMask: string | null;
  /** The explored memories of the levels above the first, by level id; the first level's is `exploredMask`. */
  exploredMasks?: Record<string, string> | undefined;
  /**
   * How many edits by hand led to the explored memory as it is, counted since the scene loaded.
   * The memory itself is no store state, so this count stands for it in the undo history: a
   * memory edit is the step that raises it, and undo and redo reach it in the order the GM
   * worked (`ExploredMemory` puts the memory back when it changes). Never saved.
   */
  exploredEdits: number;
  /**
   * How many times the GM forgot the explored memory of every level at once (Forget explored areas):
   * online players drop what they remember of a floor whose saved memory was none already. Never
   * saved, never undo-tracked; unset reads as none.
   */
  exploredForgotten?: number | undefined;
  /**
   * The values of the played campaign's player characters, one per character and resource
   * (`campaigns/partyValues/partyKeys.ts`). Mirrored from the campaign's file, undo-tracked value by
   * value, never saved with the scene: a character's tokens show them (`PartyReconciler`).
   */
  partyValues: PartyValues;
  /**
   * What each token has moved in the turn it was last moved in, by token id (`measure/turnMoves.ts`),
   * for rules that count movement per turn. Added in the step that moves the token
   * (`countTurnMove`), so undo gives the distance back; read with `movedThisTurn`. Undo-tracked
   * token by token, never saved; a state built without it has counted nothing.
   */
  turnMoves?: Record<string, TurnMove> | undefined;
  /**
   * How many fights this view has started: it tells the turns of one fight from the next one's
   * (`movementTurn`). Never saved, never undo-tracked; unset reads as none.
   */
  fightsStarted?: number | undefined;

  // Audio dirty flag (non-persisted)
  _audioDirty: boolean;

  // Tool and selection state
  activeTool: 'move' | 'select' | 'fog' | 'draw' | 'measure' | 'eraser' | 'asset' | 'note-pin' | 'laser-pointer' | 'wall' | 'audio' | 'stairs';
  /**
   * The tool in use when a press with the measure key held took the map (`holdRuler`): until it
   * is let go, `activeTool` is the measure tool, which measures with a ruler and keeps nothing,
   * and the toolbar goes on showing this tool (`measure/heldRuler.ts`). Never saved.
   */
  heldRulerFrom?: ViewState['activeTool'] | undefined;
  selectionMode: 'box' | 'lasso';
  selectedIds: string[];

  isDragging: boolean;

  // Widget settings
  widgetSettings: WidgetSettings;
  widgetValues: Record<string, number>; // Widget values separate from definitions

  isPlayerView: boolean;

  // GM view toggle (semi-transparent fog vs fully opaque)
  isGMView: boolean;

  // DM screen state
  dmNotePath: string | null;

  tokenSettings: {
    showNameplates: boolean;
    /** The text size of this scene's nameplates on the GM screen; unset is the normal size. See `clampNameplateSize`. */
    nameplateSize?: number;
    /** Keys of the collection's resources this map does not show to the GM; see `resources/sceneVisibility.ts`. */
    hiddenResources: string[];
    showInstanceBadges: boolean;
    tokenRingSize: number;
  };

  // --- Initiative Tracker ---
  initiative: InitiativeState;
  initiativeTrackerOpen: boolean;

  // Dice roll log (persisted per map, capped at 20 entries)
  diceLog: DiceRollResult[];
}

/** Token display settings of a map that never set its own. */
export const DEFAULT_TOKEN_SETTINGS: Readonly<ViewState['tokenSettings']> = {
  showNameplates: false,
  hiddenResources: [],
  showInstanceBadges: true,
  tokenRingSize: 1,
};

/** Data for a new token; the store assigns the id (unless given), kind default and instance number. */
export type TokenInput = Omit<TokenEntity, 'id' | 'kind'> & { kind?: 'token' | 'character'; id?: string };

/**
 * Fields an update may set on a token. `Character` is a superset of `Token`, so its
 * fields cover both kinds; an explicit `undefined` clears a field (statblock unlinking).
 */
export type TokenUpdates = { [K in Exclude<keyof Character, 'id' | 'kind'>]?: Character[K] | undefined };
