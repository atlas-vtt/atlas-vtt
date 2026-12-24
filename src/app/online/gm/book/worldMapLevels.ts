import { MAX_BOOK_MAPS, MAX_MAP_ENTRANCES, MAX_MAP_SIGNS, MAX_MAP_TITLE, type BookMapVeil, type BookNestedMap, type BookWorldMap, type MapEntrance, type MapPlace } from '../../protocol/index.ts';
import { imageWorldRect, worldToImage } from '../../../grid/mapStretch';
import { clippedLine } from './bookTexts.ts';
import { bookVeilOf, FogBudget, type VeilArt } from './bookVeils.ts';
import type { MapImage } from './mapImages.ts';
import type { WorldMapLevel, WorldMapSign, WorldMapTree } from './worldMapGate.ts';
import { rememberedBy, shownAt, type Remembered, type WorldMapVeil } from './worldMapVeil.ts';

/** What a map is called where its name has nothing to show. */
const UNNAMED_MAP = 'Map';

/** A readable pin as it lies on a map players are sent: that map's id (none for the world map itself), its place as shares, and the GM's pin. */
export interface PlacedSign extends MapPlace {
  readonly on?: string;
  readonly sign: WorldMapSign;
}

/** Where a GM's pin places a quest: shares of its map's image, on the map players know as `on` (none for the world map itself). */
export interface PlacedQuest extends MapPlace {
  readonly on?: string;
}

/** A world map as players are sent it, and the files its images are: the paths are the GM's and never sent. */
export interface WorldMapFile {
  /** The maps without their signs, which `WorldMapSigns` names. */
  readonly map: BookWorldMap;
  /** The vault path of each image it shows, by hash. */
  readonly paths: ReadonlyMap<string, string>;
  /** Where the GM's pins place quests on its maps, by quest id: the first pin of each that lies on its map's image, the world map's first. Never sent as such. */
  readonly questPlaces: ReadonlyMap<string, PlacedQuest>;
  /** The readable pins on its maps, `MAX_MAP_SIGNS` a map at most. Never sent as such. */
  readonly signs: readonly PlacedSign[];
}

/** A map players reach: its level, its image, what the viewer's view of it hides (its fog within what the book carries), and whose view that is. */
interface Reached {
  readonly level: WorldMapLevel;
  readonly image: MapImage;
  readonly veil?: WorldMapVeil;
  readonly viewer: string;
}

/** How the maps are looked up for one page: what it is handed is built of these, and asks for no image or art of a map it is not handed. */
export interface WorldMapLook {
  /** The image at a vault path in the page's form: null for none, undefined while it is read. */
  image(path: string): MapImage | null | undefined;
  /**
   * For a page that draws veils: whose sight it shows (`viewer`, a player) and the art each veil is
   * drawn with for them, undefined while that is read. Without, a map whose players' view hides anything is left out.
   */
  readonly veils?: {
    readonly viewer: string;
    art(veil: WorldMapVeil, remembered: Remembered | null): VeilArt | undefined;
  };
  readonly fogEdge?: WorldMapTree['fogEdge'];
}

/** A map players reach while its image may still be read. */
type Reaching = Omit<Reached, 'image'> & { readonly image: MapImage | undefined };

/**
 * Whether the viewer's view of a reached map shows a point of its world: none of its veil hides it;
 * undefined where only the size of its image, still read, can tell (what a player remembers lies on it).
 */
function shownOn({ level, image, veil, viewer }: Reaching, point: { readonly x: number; readonly y: number }): boolean | undefined {
  return shownAt(veil, point, image === undefined ? undefined : imageWorldRect({ width: image.width, height: image.height }, level.stretch), viewer);
}

/**
 * The maps players reach from the world map, nearest first: only through maps that have an image,
 * by entrances their veils do not hide from the viewer, and without a veil unless the page draws one;
 * `MAX_BOOK_MAPS` of them besides the world map, and whether an image is still read. A map's image is
 * asked for once it is reached, and the way on from a map whose image is read meanwhile is followed
 * wherever its veil tells without the image (all of it but what a player remembers). Their fog
 * shares one message's room, the world map's first (`FogBudget`).
 */
function reachable(tree: WorldMapTree, look: WorldMapLook): { readonly found: Reaching[]; readonly reading: boolean } {
  const byKey = new Map(tree.levels.map((level) => [level.key, level]));
  const budget = new FogBudget();
  const viewer = look.veils?.viewer ?? '';
  let reading = false;
  const reach = (level: WorldMapLevel | undefined): Reaching | null => {
    if (level === undefined || (look.veils === undefined && level.veil !== undefined)) return null;
    const image = look.image(level.image);
    if (image === null) return null;
    reading ||= image === undefined;
    const veil = budget.take(level.veil);
    return { level, image, viewer, ...(veil !== undefined && { veil }) };
  };
  const root = reach(byKey.get(tree.root));
  if (root === null) return { found: [], reading };
  const found = [root];
  const seen = new Set([root.level.key]);
  for (let index = 0; index < found.length && found.length <= MAX_BOOK_MAPS; index++) {
    const from = found[index]!;
    for (const entrance of from.level.entrances) {
      if (seen.has(entrance.to) || found.length > MAX_BOOK_MAPS) continue;
      const shown = shownOn(from, entrance);
      reading ||= shown === undefined;
      const next = shown === true ? reach(byKey.get(entrance.to)) : null;
      if (next === null) continue;
      seen.add(entrance.to);
      found.push(next);
    }
  }
  return { found, reading };
}

/** A point of a map's world as shares of its image, or null where it lies off the image or its veil hides it. */
function shareOf(point: { readonly x: number; readonly y: number }, reached: Reached): MapPlace | null {
  const { image, level } = reached;
  const size = { width: image.width, height: image.height };
  const pixel = worldToImage(point, size, level.stretch);
  const x = pixel.x / size.width;
  const y = pixel.y / size.height;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 && shownOn(reached, point) === true ? { x, y } : null;
}

/** Adds where a map's pins place quests, as shares of its image, on the map players know as `on`: each quest not placed yet at its first pin on the image that players see. */
function placeQuests(places: Map<string, PlacedQuest>, reached: Reached, on?: string): void {
  for (const quest of reached.level.quests ?? []) {
    if (places.has(quest.id)) continue;
    const place = shareOf(quest, reached);
    if (place !== null) places.set(quest.id, { ...place, ...(on !== undefined && { on }) });
  }
}

/** A map's readable pins that lie on its image where players see it, as shares of it, on the map players know as `on`. */
function signsOf(reached: Reached, on?: string): PlacedSign[] {
  return (reached.level.signs ?? []).flatMap((sign) => {
    const place = shareOf(sign, reached);
    return place === null ? [] : [{ ...place, ...(on !== undefined && { on }), sign }];
  }).slice(0, MAX_MAP_SIGNS);
}

/** A map's entrances as shares of its image where players see them, to maps players reach, each once on its place and never to itself, titled by the GM's pin where it has a name, else by the map it opens. */
function entrancesOf(reached: Reached, shown: ReadonlyMap<string, { readonly id: string; readonly title: string }>): MapEntrance[] {
  const { level } = reached;
  const entrances: MapEntrance[] = [];
  for (const entrance of level.entrances) {
    const target = shown.get(entrance.to);
    if (target === undefined || entrance.to === level.key) continue;
    const place = shareOf(entrance, reached);
    if (place === null) continue;
    const { x, y } = place;
    if (entrances.some((known) => known.to === target.id && known.x === x && known.y === y)) continue;
    entrances.push({ x, y, to: target.id, title: clippedLine(entrance.name, MAX_MAP_TITLE) ?? target.title, ...(entrance.icon !== undefined && { icon: entrance.icon }), ...(entrance.label !== undefined && { label: entrance.label }) });
    if (entrances.length === MAX_MAP_ENTRANCES) break;
  }
  return entrances;
}

/**
 * The world map one page is sent (`look`), with every map its GM's pins lead into that the page
 * reaches: each map once, by the id `ids` names for its asset, however many entrances lead to it,
 * so a pin back to a map the path already holds leads back. A map without an image is left out with
 * every entrance into it; null when the world map itself has none; undefined while an image or a
 * veil's art is read. A map whose players' view hides anything goes with its veil to a page that
 * draws one, its entrances, signs and quests that the viewer's view hides left out; to any other page
 * it is left out like a map without an image. Its readable pins come beside it, for `WorldMapSigns`,
 * and the places its quest pins give, for `QuestPlaces`.
 */
export function worldMapOf(tree: WorldMapTree, ids: ReadonlyMap<string, string>, look: WorldMapLook): WorldMapFile | null | undefined {
  const { found, reading } = reachable(tree, look);
  // The art is the map's own veil's: its fog may be covering the whole map here, past what the book carries.
  const arts = new Map<Reaching, VeilArt>();
  let waiting = reading;
  for (const reached of found) {
    const own = reached.level.veil;
    if (own === undefined || look.veils === undefined) continue;
    const art = look.veils.art(own, own.memory === undefined ? null : rememberedBy(own.memory, look.veils.viewer));
    if (art === undefined) waiting = true;
    else arts.set(reached, art);
  }
  // Every art is asked for, also while another or an image is read, so none that is held is let go of meanwhile.
  if (waiting) return undefined;
  const levels = found.filter((reached): reached is Reached => reached.image !== undefined);
  const shown = new Map(levels.flatMap(({ level }) => {
    const id = ids.get(level.key);
    return id === undefined ? [] : [[level.key, { id, title: clippedLine(level.title, MAX_MAP_TITLE) ?? UNNAMED_MAP }] as const];
  }));
  const veilOf = (reached: Reached): { veil?: BookMapVeil } => {
    const art = arts.get(reached);
    return reached.veil === undefined || art === undefined ? {} : { veil: bookVeilOf(reached.veil, look.fogEdge, art) };
  };
  const [root, ...nested] = levels;
  const rootId = root === undefined ? undefined : shown.get(root.level.key)?.id;
  if (root === undefined || rootId === undefined) return null;
  const paths = new Map([[root.image.image.hash, root.level.image]]);
  const maps: BookNestedMap[] = [];
  const signs = signsOf(root);
  const questPlaces = new Map<string, PlacedQuest>();
  placeQuests(questPlaces, root);
  for (const reached of nested) {
    const { level, image } = reached;
    const named = shown.get(level.key);
    if (named === undefined) continue;
    paths.set(image.image.hash, level.image);
    maps.push({ id: named.id, title: named.title, image: image.image, width: image.width, height: image.height, entrances: entrancesOf(reached, shown), ...veilOf(reached) });
    signs.push(...signsOf(reached, named.id));
    placeQuests(questPlaces, reached, named.id);
  }
  const entrances = entrancesOf(root, shown);
  const map: BookWorldMap = { image: root.image.image, width: root.image.width, height: root.image.height, ...(maps.length > 0 && { id: rootId, entrances, maps }), ...veilOf(root) };
  return { map, paths, questPlaces, signs };
}
