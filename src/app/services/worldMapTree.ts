import type { App } from 'obsidian';
import { NO_STRETCH } from '../grid/mapStretch';
import { hexLayoutOfGrid, pinDisplayPoint } from '../grid/hexLinks';
import type { HexLayout } from '../grid/hexGeometry';
import { resolveMeasurementSettings } from '../grid/measurementFormat';
import { t } from '../i18n';
import type { WorldMapEntrance, WorldMapLevel, WorldMapLock, WorldMapQuest, WorldMapSign, WorldMapTree } from '../online/gm/book/worldMapGate.ts';
import { isLitScene, mayShowAt, onFloor, veilOf, type WorldMapVeil } from '../online/gm/book/worldMapVeil.ts';
import { floorPlacement } from '../online/gm/floorPlacement.ts';
import { isReadablePin } from '../online/gm/pins/ReadablePins.ts';
import { sentPinFace } from '../online/gm/pins/sentPinFace.ts';
import { sentPinName } from '../online/gm/pins/sentPinName.ts';
import { ownPinName } from '../tools/pinNames';
import type { DrawingStroke, NotePin, TextElement } from '../types';
import type { GridState } from '../types/gridTypes';
import type { SceneLevel } from '../types/sceneLevelTypes';
import { isRecord } from '../utils/guards';
import { AssetService, type Asset } from './AssetService';
import { mapRules } from './mapRules';
import { linkedMapPath, sceneLinkTarget } from './sceneLinks';
import { SettingsService } from './SettingsService';
import { worldMapArtwork } from './worldMap';
import { floorPins, linkedNote, shownPins } from './worldMapPins';
import { NO_PLAYER_MEMORIES, WorldMapReads, type PlayerMemories, type SceneRead, type WorldMapRead } from './worldMapReads';
import { readFogEdge } from '../fog/fogEdge';
import { levelAlignmentsOf, levelImagePlacement } from '../levels/levelAlignment';
import { pinSceneLevel } from '../levels/pinSceneLevel';
import { floorOnPlayersMap } from './playersFloors';
import { firstLevelId, hasLevels, levelById } from '../levels/sceneLevels';
import { levelLabel } from '../react/components/levels/levelEditing';

/** The world map's maps as read (null: the world map has no artwork, or is no map), and the scene files and notes they were read from, whose changes may change them. */
export interface WorldMapTreeRead {
  readonly tree: WorldMapTree | null;
  readonly scenePaths: readonly string[];
  /** The notes the world map's pins link that are not scenes: a quest's id is read from its note. */
  readonly notePaths: readonly string[];
}

/** A map of the tree: a plain map or a scene, and of a scene with several levels the floor shown (null: its first). */
interface TreeMap {
  readonly asset: Asset;
  readonly floor: string | null;
  /** A pin opens it there, so its name says the floor's; one players switch to from another floor goes by the scene's. */
  readonly named?: true;
}

/** The key of a map of the tree: the asset's id, with the floor where it is not the scene's first. */
const keyOf = ({ asset, floor }: TreeMap): string => (floor === null ? asset.id : `${asset.id}#${floor}`);

/** The map image of a floor above a scene's first, as the scene file names it; null where the floor has none. */
function floorImage(levels: SceneLevel[] | undefined, floor: string): string | null {
  return levelById(levels, floor)?.background ?? null;
}

/**
 * The tree's maps, each scene file read once. A pin that opens its scene on a floor above the first
 * (`pinSceneLevel`) leads into that floor's map, whose own pins lead on; one whose floor has no map
 * players may be shown, or that names none, leads into the first floor. The scene's last viewed floor
 * is the GM's own view, never one players were shown. Each floor goes with what players' view of it
 * hides (`veilOf`), and a pin leads on only where some player may see it: never from under fog. The
 * vault is read through `read` (`WorldMapRead`).
 */
class TreeReader {
  private readonly scenes = new Map<string, Promise<SceneRead | null>>();
  /** The scene files read so far. */
  readonly scenePaths = new Set<string>();
  /** The notes the pins read so far link, besides scenes. */
  readonly notePaths = new Set<string>();

  constructor(private readonly app: App, private readonly sceneAssets: ReadonlyMap<string, Asset>, private readonly reads: WorldMapRead, private readonly memories: PlayerMemories) {}

  scene(mapPath: string): Promise<SceneRead | null> {
    let read = this.scenes.get(mapPath);
    if (!read) {
      read = this.reads.scene(this.app, mapPath);
      this.scenes.set(mapPath, read);
      this.scenePaths.add(mapPath);
    }
    return read;
  }

  /** The map a pin of the scene at `mapPath` opens, or null where it opens no scene of the tree. */
  async target(mapPath: string, pin: NotePin): Promise<TreeMap | null> {
    const linked = linkedMapPath(pin.notePath);
    const asset = linked === null ? undefined : this.sceneAssets.get(sceneLinkTarget(mapPath, linked) ?? '');
    const targetPath = asset?.type === 'scene' ? asset.data?.mapPath : undefined;
    if (asset === undefined || targetPath === undefined) return null;
    const levels = (await this.scene(targetPath))?.levels;
    const opened = pinSceneLevel(pin, levels);
    const floor = opened === null || opened === firstLevelId(levels) || floorImage(levels, opened) === null ? null : opened;
    return floor === null ? { asset, floor } : { asset, floor, named: true };
  }

  /** The other floors of the scene of a map that players may switch to from it (`floorOnPlayersMap`), the lowest first; each a map of its own. */
  private otherFloors({ asset, floor }: TreeMap, { state, levels }: SceneRead): TreeMap[] {
    if (!hasLevels(levels)) return [];
    const first = firstLevelId(levels);
    return levels
      .filter((level) => level.id !== (floor ?? first) && level.background !== null && floorOnPlayersMap(level, { levels, lighting: state.lighting, objects: state.objects }))
      .map((level) => ({ asset, floor: level.id === first ? null : level.id }));
  }

  /** What the pins of a floor say to players of it: the maps they open, those kept closed, the quests they place and the notes players may read. */
  private async pins(key: string, mapPath: string, pins: readonly NotePin[], layout: HexLayout | null, veil: WorldMapVeil | undefined): Promise<Pick<WorldMapLevel, 'entrances' | 'locks' | 'quests' | 'signs'> & { leadsTo: TreeMap[] }> {
    const entrances: WorldMapEntrance[] = [];
    const locks: WorldMapLock[] = [];
    const leadsTo: TreeMap[] = [];
    const quests: WorldMapQuest[] = [];
    const placing = new Set<string>();
    const shownName = (pin: NotePin): { shownName?: string } => {
      const { name } = sentPinName(pin);
      return name === undefined ? {} : { shownName: name };
    };
    for (const pin of shownPins(pins)) {
      const { x, y } = pinDisplayPoint(pin, layout);
      const note = linkedNote(this.app, pin, mapPath);
      if (note !== null) {
        this.notePaths.add(note.path);
        if (note.id !== undefined) {
          quests.push({ x, y, id: note.id });
          placing.add(pin.id);
        }
        continue;
      }
      // What lies behind a closed way stays the GM's: it is not looked up, let alone led to.
      if (pin.locked === true && linkedMapPath(pin.notePath) !== null) {
        locks.push({ x, y, ...sentPinFace(pin), ...shownName(pin) });
        continue;
      }
      const target = await this.target(mapPath, pin);
      const to = target === null ? key : keyOf(target);
      if (target === null || to === key) continue;
      const name = ownPinName(pin);
      entrances.push({ x, y, to, ...sentPinFace(pin), ...(name !== null && { name }), ...shownName(pin) });
      if (mayShowAt(veil, { x, y }) && !leadsTo.some((known) => keyOf(known) === to)) leadsTo.push(target);
    }
    const signs: WorldMapSign[] = pins.filter((pin) => isReadablePin(pin) && !placing.has(pin.id)).map((pin) => {
      const { x, y } = pinDisplayPoint(pin, layout);
      return { x, y, map: mapPath, pin: pin.id, link: pin.notePath, ...sentPinFace(pin), ...shownName(pin) };
    });
    return { entrances, ...(locks.length > 0 && { locks }), ...(quests.length > 0 && { quests }), ...(signs.length > 0 && { signs }), leadsTo };
  }

  /** One map of the tree and the maps its pins open; null when it has no artwork. */
  async read(map: TreeMap): Promise<{ level: WorldMapLevel; leadsTo: TreeMap[] } | null> {
    const { asset, floor } = map;
    const mapPath = asset.type === 'scene' ? asset.data?.mapPath : undefined;
    const scene = mapPath ? await this.scene(mapPath) : null;
    const image = floor !== null ? floorImage(scene?.levels, floor) : mapPath && scene !== null ? await this.reads.artwork(this.app, mapPath, scene, asset.id, () => worldMapArtwork(this.app, asset)) : await worldMapArtwork(this.app, asset);
    if (image === null) return null;
    const key = keyOf(map);
    const level = levelById(scene?.levels, floor);
    const title = map.named && scene?.levels && level ? t('levels.worldMapFloor', { scene: asset.name, level: levelLabel(scene.levels, level) }) : asset.name;
    if (!mapPath || scene === null) return { level: { key, title, image, stretch: NO_STRETCH, entrances: [] }, leadsTo: [] };
    const { state, levels } = scene;
    const grid = isRecord(state.grid) ? (state.grid as unknown as GridState) : null;
    const layout = hexLayoutOfGrid(typeof grid?.size === 'number' ? grid : null);
    const shown = floor ?? firstLevelId(levels);
    const aligned = { levels, grid, levelAlignments: levelAlignmentsOf(levels) };
    const placement = floorPlacement(aligned, shown, image);
    const sight = isLitScene(scene) ? await this.reads.sight(mapPath, scene, shown, this.memories) : undefined;
    const lights = sight === 'all' ? this.reads.lights(mapPath, scene, shown, resolveMeasurementSettings(mapRules(this.app, mapPath).settings?.gridDefaults, grid).unitDistance) : [];
    const veil = veilOf(scene, shown, this.reads.fog(mapPath, scene, shown), placement, sight, lights);
    const { leadsTo, ...pins } = await this.pins(key, mapPath, floorPins(scene, shown), layout, veil);
    const objects = isRecord(state.objects) ? state.objects : {};
    const drawings = onFloor(objects, 'drawings', shown, levels) as Record<string, DrawingStroke>;
    const texts = onFloor(objects, 'texts', shown, levels) as Record<string, TextElement>;
    const drawn = Object.keys(drawings).length + Object.keys(texts).length > 0;
    const place = hasLevels(levels) ? levels.findIndex((entry) => entry.id === shown) : -1;
    return {
      level: {
        key, title, image, stretch: levelImagePlacement(aligned, shown), ...pins,
        ...(place >= 0 && { floor: { scene: asset.id, index: place, offered: floorOnPlayersMap(levels![place]!, { levels, lighting: state.lighting, objects }) } }),
        ...(drawn && { annotations: { drawings, texts, placement } }),
        ...(veil !== undefined && { veil }),
      },
      leadsTo: [...leadsTo, ...this.otherFloors(map, scene)],
    };
  }
}

/**
 * The world map of a campaign, by its asset id, with every scene its pins lead into and theirs in
 * turn, nearest first, each once, `maxLevels` of them at most besides the world map. The campaign's
 * other world maps (`worlds`, all of them in the GM's order) come right after it, and where it has no
 * artwork the first of them that has takes its place; so do the other floors of a scene that players may
 * switch to come after the maps its pins lead into (`WorldMapLevel.floor`). A pin leads on
 * where players may see it (not the GM's alone) and it opens a scene of the same collection (an older
 * link into another collection opens the scene at the same place in its own, as on the map) and the GM left the
 * way open (`NotePin.locked` shows it closed: `WorldMapLevel.locks`); a pin
 * back to the world map leads to it. A map without scene has no pins. A pin that opens its scene on a
 * floor above the first leads into that floor's map, a map of its own in the tree, as it opens on the
 * GM's map. Every image must be its map's artwork (a floor's: the map its scene file names for it),
 * wherever it lies in the vault: a map without one is left out with the maps only it leads to, and a
 * world map without one is none. A pin that links a quest note places the quest on its map
 * (`WorldMapLevel.quests`) once the note has its id; any other pin the GM made readable is a sign on
 * its map (`WorldMapLevel.signs`). A map whose players' view hides anything (fog, or darkness where
 * a player remembers nothing on a lit scene) carries its veil (`WorldMapLevel.veil`), and the tree the
 * GM's fog edge: a map is in it fogged or not, but none reached only through a pin under fog, and what
 * its veil hides from each player is left out of what that player is sent (`worldMapOf`). What players
 * remember of lit scenes is read from `memories`. The scene files read go with the tree, a world map
 * without artwork's too: saving one may give it some. The vault is read through `reads`, which keeps
 * what was read for later reads once it is kept (`WorldMapRead.keep`).
 */
export async function worldMapTree(app: App, assetId: string, maxLevels: number, reads: WorldMapRead = new WorldMapReads().begin(), memories = NO_PLAYER_MEMORIES, worlds: readonly string[] = [assetId]): Promise<WorldMapTreeRead> {
  const assets = AssetService.getInstance(app);
  const found = await Promise.all([assetId, ...worlds.filter((id) => id !== assetId)].map(async (id) => ({ id, asset: await assets.getAssetById(id) })));
  const roots = found.flatMap(({ id, asset }) => (asset?.id === id && (asset.type === 'map' || asset.type === 'scene') ? [asset] : []));
  const scenes = new Map((await assets.getAssets(undefined, 'scene')).flatMap((scene) => (scene.type === 'scene' && scene.data?.mapPath ? [[scene.data.mapPath, scene] as const] : [])));
  const reader = new TreeReader(app, scenes, reads, memories);
  const levels: WorldMapLevel[] = [];
  const queue: TreeMap[] = roots.map((asset) => ({ asset, floor: null }));
  const seen = new Set(queue.map(keyOf));
  for (let index = 0; index < queue.length && levels.length <= maxLevels; index++) {
    const read = await reader.read(queue[index]!);
    // No world map left: what a scene without artwork leads to is no world map in its place.
    if (levels.length === 0 && read === null && index >= roots.length - 1) return { tree: null, scenePaths: [...reader.scenePaths], notePaths: [] };
    if (read === null) continue;
    levels.push(read.level);
    for (const next of read.leadsTo) {
      if (seen.has(keyOf(next))) {
        // A floor waiting as another's neighbour that a pin opens by name too goes by the floor's name.
        const waiting = queue.findIndex((map, at) => at > index && keyOf(map) === keyOf(next));
        if (next.named && waiting >= 0) queue[waiting] = next;
        continue;
      }
      seen.add(keyOf(next));
      queue.push(next);
    }
  }
  const root = levels[0]?.key;
  if (root === undefined) return { tree: null, scenePaths: [], notePaths: [] };
  const beside = worlds.filter((id) => roots.some((asset) => asset.id === id) && levels.some((level) => level.key === id));
  const settings = SettingsService.forApp(app);
  const fogEdge = settings === undefined ? undefined : readFogEdge(settings.get('fogEdge'));
  return { tree: { root, levels, ...(beside.length > 1 && { worlds: beside }), ...(fogEdge !== undefined && { fogEdge }) }, scenePaths: [...reader.scenePaths], notePaths: [...reader.notePaths] };
}
