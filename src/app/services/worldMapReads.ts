import { TFile, type App } from 'obsidian';
import { readSceneLighting, exploredMemoryOn } from '../lighting/sceneLightingOptions';
import { readExploredMask } from '../lighting/exploredMaskCodec';
import { readExploredMasks, readSceneLevels } from '../levels/levelFile';
import { exploredMaskOf } from '../levels/sceneLevels';
import { groundLights, type GroundLight } from '../online/gm/book/litGround.ts';
import { bookDrawsLight } from '../online/gm/book/litWhole.ts';
import { someoneExplored } from '../online/gm/book/floorShows.ts';
import { floorFog, isLitScene, ownSightOn, type FloorFog, type LitSight, type Remembered } from '../online/gm/book/worldMapVeil.ts';
import { decodeMaskAlpha, type MaskDecoder } from '../online/gm/exploredMaskAlpha.ts';
import type { MemoryFloor } from '../online/gm/memory/memoryPorts.ts';
import type { SceneLevel } from '../types/sceneLevelTypes';
import { isRecord } from '../utils/guards';
import { isPersistedMapEnvelope } from './MapPersistence';

/** A scene file as the tree reads it: its state, and its levels with the first one's map in place. */
export interface SceneRead {
  readonly state: Record<string, unknown>;
  readonly levels: SceneLevel[] | undefined;
}

/** What players of the campaign played remember of its scenes, and whether they all see the party's memory. */
export interface PlayerMemories {
  /** Whether every player sees the party's memory (`everyoneSharesVision`). */
  shared(): boolean;
  /** What each player saved of a floor, as a PNG data URL, by player id; none where the campaign keeps none. */
  of(floor: MemoryFloor): Promise<ReadonlyMap<string, string>>;
}

export const NO_PLAYER_MEMORIES: PlayerMemories = { shared: () => false, of: () => Promise.resolve(new Map()) };

/** A scene's artwork as looked up: the image, or none and the image path whose coming could give it one (null: only another scene file could). */
type Artwork = { readonly path: string } | { readonly path: null; readonly waits: string | null };

/** A scene file as last parsed, by the text it was parsed from, with what was read of it since. */
interface Parsed {
  readonly text: string;
  readonly read: SceneRead | null;
  readonly fogs: Map<string | null, FloorFog>;
  readonly lights: Map<string, readonly GroundLight[]>;
  readonly artwork: Map<string, Promise<Artwork>>;
}

/** What the reads of the world map's tree kept for the next: scene files as parsed and memories as decoded, by what they were read from. */
interface Kept {
  scenes: ReadonlyMap<string, Parsed>;
  masks: ReadonlyMap<string, Promise<Remembered | null>>;
}

/** The saved state of a scene file, or null when it cannot be read. */
function parse(text: string): SceneRead | null {
  try {
    const envelope: unknown = JSON.parse(text);
    if (!isPersistedMapEnvelope(envelope) || !isRecord(envelope.state)) return null;
    const { state } = envelope;
    return { state, levels: readSceneLevels(state.levels, typeof state.background === 'string' ? state.background : null) };
  } catch {
    return null;
  }
}

/**
 * What the world map's tree reads of the vault, kept from one read to the next (`begin`) so that a read
 * after a change does again only what the change asks for.
 */
export class WorldMapReads {
  private readonly kept: Kept = { scenes: new Map(), masks: new Map() };

  constructor(private readonly decode: MaskDecoder = decodeMaskAlpha) {}

  /** A read of the tree that finds what the reads kept before it, and changes nothing of it until it is kept (`WorldMapRead.keep`). */
  begin(): WorldMapRead {
    return new WorldMapRead(this.kept, this.decode);
  }
}

/**
 * One read of the world map's tree over what earlier reads kept (`WorldMapReads`): a scene file is
 * parsed once while its text stays the same, each floor's fog is folded and its lights are traced once per parse, a scene's
 * artwork is looked up once per parse (while its image is there, and while the image it names but lacks
 * has not come: `waiting`), and a memory is decoded once while it reads the same. How players see a lit
 * floor follows the table's rule (`floorEyes`): all of it where sight hides nothing there, else the
 * party's memory where everyone sees by the party's eyes (`PlayerMemories.shared`), else each player's
 * own. All it reads is its own until `keep`, so a read another has overtaken changes nothing.
 */
export class WorldMapRead {
  private readonly scenes = new Map<string, Parsed>();
  private readonly masks = new Map<string, Promise<Remembered | null>>();
  /** The images the scenes read name but lack, whose coming could give one of them artwork. */
  readonly waiting = new Set<string>();

  constructor(private readonly kept: Kept, private readonly decode: MaskDecoder) {}

  /** The saved state of the scene file at `mapPath`, or null when there is none or it cannot be read. */
  async scene(app: App, mapPath: string): Promise<SceneRead | null> {
    const file = app.vault.getAbstractFileByPath(mapPath);
    if (!(file instanceof TFile)) return null;
    const text = await app.vault.cachedRead(file);
    const own = this.scenes.get(mapPath);
    if (own?.text === text) return own.read;
    const known = this.kept.scenes.get(mapPath);
    // What was read of a kept parse is copied, so that what this read adds stays its own.
    const parsed: Parsed = known?.text === text ? { ...known, fogs: new Map(known.fogs), lights: new Map(known.lights), artwork: new Map(known.artwork) } : { text, read: parse(text), fogs: new Map(), lights: new Map(), artwork: new Map() };
    this.scenes.set(mapPath, parsed);
    return parsed.read;
  }

  /** The fog of floor `floor` of a scene this read (`floorFog`). */
  fog(mapPath: string, scene: SceneRead, floor: string | null): FloorFog {
    const fogs = this.parsedOf(mapPath, scene)?.fogs;
    const known = fogs?.get(floor);
    if (known !== undefined) return known;
    const fog = floorFog(scene, floor);
    fogs?.set(floor, fog);
    return fog;
  }

  /** The lights that shine on a floor this read (`groundLights`), in the units `unitDistance` gives a cell. */
  lights(mapPath: string, scene: SceneRead, floor: string | null, unitDistance: number): readonly GroundLight[] {
    const lights = this.parsedOf(mapPath, scene)?.lights;
    const key = `${unitDistance}\n${floor ?? ''}`;
    const known = lights?.get(key);
    if (known !== undefined) return known;
    const found = groundLights(scene, floor, { unitDistance });
    lights?.set(key, found);
    return found;
  }

  /**
   * The artwork of a scene's asset (`find`), looked up once while its scene file reads the same and its
   * image is there. None found stays none until the image the scene names comes into the vault (a
   * sync, a restore): only that, or another scene file, could give the scene artwork.
   */
  async artwork(app: App, mapPath: string, scene: SceneRead, assetId: string, find: () => Promise<string | null>): Promise<string | null> {
    const exists = (path: string): boolean => app.vault.getAbstractFileByPath(path) instanceof TFile;
    const parsed = this.parsedOf(mapPath, scene);
    const known = await parsed?.artwork.get(assetId);
    if (known !== undefined && (known.path === null ? known.waits === null || !exists(known.waits) : exists(known.path))) {
      if (known.path === null && known.waits !== null) this.waiting.add(known.waits);
      return known.path;
    }
    const background = typeof scene.state.background === 'string' ? scene.state.background : null;
    const found = find().then((path): Artwork => {
      const waits = path === null && background !== null && !exists(background) ? background : null;
      if (waits !== null) this.waiting.add(waits);
      return path !== null ? { path } : { path: null, waits };
    });
    parsed?.artwork.set(assetId, found);
    return (await found).path;
  }

  /**
   * How players see floor `floor` of a lit scene: all of it where sight hides nothing there, unless the
   * book cannot draw its light as the table does (`bookDrawsLight`: then nothing), else what they
   * remember (`Memories`, of the campaign `memories` reads), nothing where the scene keeps no memory.
   */
  async sight(mapPath: string, scene: SceneRead, floor: string | null, memories: PlayerMemories): Promise<LitSight> {
    const { state, levels } = scene;
    if (!ownSightOn(scene)) return bookDrawsLight(scene, floor) ? 'all' : { party: null };
    if (!exploredMemoryOn(readSceneLighting(state.lighting))) return { party: null };
    if (memories.shared()) {
      const party = exploredMaskOf({ exploredMask: readExploredMask(state.exploredMask), exploredMasks: readExploredMasks(state.exploredMasks, levels), levels }, floor);
      return { party: party === null ? null : await this.mask(party) };
    }
    const own = new Map<string, Remembered>();
    for (const [player, mask] of await memories.of({ mapPath, level: floor })) {
      const remembered = await this.mask(mask);
      if (remembered !== null) own.set(player, remembered);
    }
    return { own };
  }

  /** The floors of a scene with levels that some player remembers exploring, as `sight` reads their memories. */
  async explored(mapPath: string, scene: SceneRead, memories: PlayerMemories): Promise<ReadonlySet<string>> {
    if (!isLitScene(scene)) return new Set();
    const found = await Promise.all((scene.levels ?? []).map(async ({ id }) => (someoneExplored(await this.sight(mapPath, scene, id, memories)) ? [id] : [])));
    return new Set(found.flat());
  }

  /** Keeps what this read read for the reads after it, in place of all kept before: what it did not ask for is let go of. */
  keep(): void {
    this.kept.scenes = this.scenes;
    this.kept.masks = this.masks;
  }

  private parsedOf(mapPath: string, scene: SceneRead): Parsed | undefined {
    const parsed = this.scenes.get(mapPath);
    return parsed?.read === scene ? parsed : undefined;
  }

  /** A saved memory as remembered: decoded once while it reads the same; null where it cannot be read. */
  private mask(mask: string): Promise<Remembered | null> {
    const remembered = this.masks.get(mask) ?? this.kept.masks.get(mask) ?? this.decode(mask).catch(() => null).then((alpha) => (alpha === null ? null : { mask, remembered: alpha }));
    this.masks.set(mask, remembered);
    return remembered;
  }
}
