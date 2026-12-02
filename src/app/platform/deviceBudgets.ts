import type { LightingQualityLevel } from '../lighting/lightingQuality';

/**
 * What Atlas may hold at once on a device. Pure numbers without Obsidian, so the workers that
 * are handed them, and their defaults, read the same table as the window.
 */

/** `desktop`: a renderer process with gigabytes to itself. `mobile`: a web view the system ends without a word once it holds too much (about 2 GB on a base iPad). */
export type MemoryClass = 'desktop' | 'mobile';

export interface DeviceBudgets {
  /** Image workers at most; beyond the desktop's six they add little for batches of token art and cost memory. */
  readonly imageWorkers: number;
  /**
   * Decoded pixels all running image jobs may hold together, in bytes. Token art runs in parallel;
   * a job larger than the budget runs alone.
   */
  readonly imageWorkerBudget: number;
  /**
   * Workers that encode map tesserae for the tessera worker's builds, at most. Each holds one
   * tessera; 0 encodes on the tessera worker itself, one at a time.
   */
  readonly tesseraEncoders: number;
  /** Decoded pyramid levels all builds of the tessera worker may hold together, in bytes. */
  readonly decodedLevelsBudget: number;
  /**
   * Grid detections run at once, each on a worker of its own that holds a picture of up to 4096 px
   * a side and some 300 MB while it searches: a huge map's whole picture and its windows. One runs
   * them one after the other.
   */
  readonly gridDetections: number;
  /** The map tile cache never grows past this many bytes, whatever the quota. */
  readonly tileCacheMax: number;
  /** Share of the origin's storage quota the map tile cache may take. */
  readonly tileCacheQuotaShare: number;
  /** Graphics memory the tile textures of one renderer (a view: its map, roof, floor ghost and levels below together) may take beyond the pinned ones, in bytes. */
  readonly tileTextureBudget: number;
  /**
   * Whether token art no token shows (the scene before's, kept for a switch back) stays on the GPU until
   * the art cache lets it go. Without it, PIXI's garbage collection unloads it a minute after its last draw.
   */
  readonly idleTokenArtOnGpu: boolean;
  /** The finest lighting quality Atlas picks for the device by itself; the GM's own choice always wins. */
  readonly lightingQualityDefault: LightingQualityLevel;
  /** Dice stages a document builds ahead of the first roll. */
  readonly diceWarmStages: number;
  /** Texels along a side of the dice's shadow map; its blur's reach and taps follow it (`stageShadow.ts`). */
  readonly diceShadowMap: number;
  /**
   * Decoded bytes (four a pixel) of the largest image an import decodes whole. A larger source is
   * refused: the job would run alone and past every budget, since nothing decodes a part of it.
   */
  readonly imageSourceBytes: number;
  /** Bytes of the largest Universal VTT file read: its text, its JSON and its image are held together. */
  readonly uvttFileBytes: number;
  /** Bytes of all Universal VTT files read together as the floors of one scene. */
  readonly uvttFloorsBytes: number;
  /** Pixels of the largest map the dungeon generator draws, on one canvas of its worker. */
  readonly generatedMapPixels: number;
  /** The longest side of a map the dungeon generator draws. */
  readonly generatedMapSide: number;
  /** Bytes of the largest video an import takes as an animated map: the whole file is held to be played. */
  readonly videoMapBytes: number;
  /**
   * Bytes of the largest video a token plays or an import takes as token art; a larger one shows its
   * first frame. Each distinct video a scene shows is held whole, playing or not.
   */
  readonly tokenVideoBytes: number;
  /**
   * Distinct token videos that play at once, each with a decoder and an upload a frame; the others,
   * after them in the order they were loaded, hold the frame they show.
   */
  readonly tokenVideosPlaying: number;
  /** The longest side of the canvas the fog is composed on; a larger map's fog is drawn coarser (`fogCanvasScale`). */
  readonly fogCanvasSide: number;
  /**
   * The most pixels of the canvas the fog is composed on, which its texture holds as many of; a larger map's
   * fog is drawn coarser and grows past its outline by what the coarser pixels blur (`fogCoverGrowth`).
   */
  readonly fogCanvasPixels: number;
  /**
   * The most device pixels a CSS pixel counts for when a map's level of detail is chosen (`viewportCamera`):
   * a finer screen draws the map from the tiles of this pixel ratio, magnified, instead of holding more of them.
   */
  readonly mapLevelPixelRatio: number;
}

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

/** The desktop app: what Atlas always used. */
export const DESKTOP_BUDGETS: DeviceBudgets = {
  imageWorkers: 6,
  // A huge map (150 megapixels hold 1.2 GB while converting, the largest 2.1 GB) runs alone.
  imageWorkerBudget: GIB,
  tesseraEncoders: 6,
  decodedLevelsBudget: GIB,
  // A huge map's whole picture and its six windows (`MAX_WINDOWS`) at once.
  gridDetections: 7,
  // Room for a few gigapixel maps' lossless tesserae (about 1.3 GB each).
  tileCacheMax: 4 * GIB,
  tileCacheQuotaShare: 0.1,
  tileTextureBudget: 160 * MIB,
  idleTokenArtOnGpu: true,
  lightingQualityDefault: 'high',
  // As many as rolls stand at once and one for the roll that fades out as the next arrives.
  diceWarmStages: 4,
  diceShadowMap: 1024,
  // Whatever the browser decodes (`decodeLimits.ts`).
  imageSourceBytes: Infinity,
  // Exports with a large JPEG reach 30 MB; the same map as PNG is several times that.
  uvttFileBytes: 150 * MIB,
  uvttFloorsBytes: 400 * MIB,
  // The generator's own limits (`layoutSize.ts`).
  generatedMapPixels: Infinity,
  generatedMapSide: Infinity,
  videoMapBytes: 500 * MIB,
  // As many playing token videos as fill an animated map's budget: 16 × 32 MiB, about 500 MiB.
  tokenVideoBytes: 32 * MIB,
  tokenVideosPlaying: 16,
  // Half the map's own pixels up to 10,000 × 10,000 (with the canvas' room around it): 108 MB of canvas and as
  // much texture at most. A 20,000 px map's fog has a pixel for 3.9 of its pixels instead of 2.
  fogCanvasSide: Infinity,
  fogCanvasPixels: 5200 * 5200,
  mapLevelPixelRatio: Infinity,
};

/**
 * Tablets: together well under the smallest web content limit, with room for the canvases and the
 * page itself. They start low on purpose; a tablet that runs out of memory reloads blank.
 */
export const MOBILE_BUDGETS: DeviceBudgets = {
  imageWorkers: 2,
  imageWorkerBudget: 256 * MIB,
  // Not tried on a tablet's web view yet: its builds encode one tessera at a time as before.
  tesseraEncoders: 0,
  decodedLevelsBudget: 256 * MIB,
  gridDetections: 1,
  tileCacheMax: 512 * MIB,
  tileCacheQuotaShare: 0.05,
  tileTextureBudget: 96 * MIB,
  // Two scenes' art at once would not fit beside the tiles; what the map shows stays.
  idleTokenArtOnGpu: false,
  lightingQualityDefault: 'balanced',
  diceWarmStages: 1,
  diceShadowMap: 512,
  // What the image workers may hold: a map of 8192 × 8192 pixels, the largest canvas of iPadOS 18.
  imageSourceBytes: 256 * MIB,
  uvttFileBytes: 64 * MIB,
  uvttFloorsBytes: 128 * MIB,
  // One canvas every iPadOS draws on (4096 × 4096), in any shape its web view takes.
  generatedMapPixels: 4096 * 4096,
  generatedMapSide: 8192,
  videoMapBytes: 128 * MIB,
  // Half an animated map's budget (4 × 16 MiB), since the tiles share the web view: and a tablet's
  // hardware decoders are few, a stream beyond them decodes on its CPU.
  tokenVideoBytes: 16 * MIB,
  tokenVideosPlaying: 4,
  // With the room its blurred copy takes around it, within the canvas every iPadOS draws on (4096 × 4096).
  fogCanvasSide: 3072,
  fogCanvasPixels: 3072 * 3072,
  // An iPad's screen is 2: tiles of 1.5 hold a little over half as many texels in view, and a map texel never
  // covers more than 1.33 of its pixels (`MIN_TEXEL_SCREEN_PX`).
  mapLevelPixelRatio: 1.5,
};

export function budgetsFor(memoryClass: MemoryClass): DeviceBudgets {
  return memoryClass === 'mobile' ? MOBILE_BUDGETS : DESKTOP_BUDGETS;
}

/** Image workers on a device with `cores` logical processors: one core stays free for Obsidian itself. */
export function imageWorkerCount(budgets: DeviceBudgets, cores: number): number {
  return Math.min(budgets.imageWorkers, Math.max(1, cores - 1));
}

/**
 * Tessera encoders on a device with `cores` logical processors: half of them, so the window, the
 * tessera worker and grid detection on a new map keep theirs.
 */
export function tesseraEncoderCount(budgets: DeviceBudgets, cores: number): number {
  return Math.min(budgets.tesseraEncoders, Math.floor(cores / 2));
}

/**
 * Grid detections at once on a device with `cores` logical processors: one core stays free for
 * Obsidian itself, and four or fewer run them one after the other.
 */
export function gridDetectionCount(budgets: DeviceBudgets, cores: number): number {
  return cores <= 4 ? 1 : Math.min(budgets.gridDetections, cores - 1);
}
