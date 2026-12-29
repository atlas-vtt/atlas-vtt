import { sha256Hex } from '../assetServe.ts';
import type { AssetStoring } from '../assets/assetUses.ts';
import type { VaultImage } from '../TokenShare.ts';
import { AskedAnswer } from './askedAnswer.ts';
import { VeilArts, type VeilArt } from './bookVeils.ts';
import type { FogPictureFile } from '../fogPicture.ts';
import type { LightDrawer } from './lightPicture.ts';
import { MapImages, type FileStat, type MapForm, type MapImage, type MapImageProblem } from './mapImages.ts';
import type { Remembered, WorldMapVeil } from './worldMapVeil.ts';
import type { WorldMapAnswer, WorldMapTree } from './worldMapGate.ts';
import { worldMapOf, type WorldMapFile } from './worldMapLevels.ts';
import { t } from '../../../i18n';

export type { FileStat, MapForm, MapImageProblem } from './mapImages.ts';
export type { WorldMapFile } from './worldMapLevels.ts';
export type { WorldMapAnswer, WorldMapTree } from './worldMapGate.ts';

/** Why players get no world map: its image cannot be sent (`MapImageProblem`), or the map or scene chosen shows none. */
export type WorldMapProblem = MapImageProblem | 'no-image';

export interface WorldMapPorts {
  /** The file at a vault path as it is now, or null when there is none. */
  stat(path: string): FileStat | null;
  /** The image at a vault path, or null when it is missing or of a type players cannot be sent. */
  readImage(path: string): Promise<VaultImage | null>;
  /** The world map that may be shown now with the maps it leads into (`WorldMapAnswer`): Atlas answers from the campaign being played. */
  source(): Promise<WorldMapAnswer>;
  /** A map that was being looked up or read is known now. */
  read(): void;
  /** How players are handed images the store keeps for them. */
  readonly stored?: AssetStoring | undefined;
  /** The vault's picture at a path as players may be sent it as the fog's; without it the book's fog is plain. */
  readFogPicture?(path: string): Promise<FogPictureFile | null>;
  /** Draws the lights of a map of the book players see all of; without it such a map shows by its ambient light alone. */
  drawLights?: LightDrawer | undefined;
}

/** What the GM is told when the world map's image cannot be sent to players. */
export const WORLD_MAP_PROBLEM_TEXT: Readonly<Record<WorldMapProblem, string>> = {
  'no-image': t('online.worldMap.noImage'),
  missing: t('online.worldMap.missing'),
  'too-large': t('online.worldMap.tooLarge'),
  unreadable: t('online.worldMap.unreadable'),
  unstored: t('online.worldMap.unstored'),
};

/** The tree Atlas answered, with the id players know each of its maps by. */
interface NamedTree {
  readonly tree: WorldMapTree;
  readonly ids: ReadonlyMap<string, string>;
}

/** The id players know a map by: made from its asset id, so it stays while the map does and says nothing of it. */
async function mapId(key: string): Promise<string> {
  return (await sha256Hex(new Uint8Array(new TextEncoder().encode(`atlas-book-map\n${key}`)))).slice(0, 24);
}

async function named(tree: WorldMapAnswer): Promise<NamedTree | 'no-image' | null> {
  if (tree === null || tree === 'no-image') return tree;
  const ids = new Map(await Promise.all(tree.levels.map(async (level) => [level.key, await mapId(level.key)] as const)));
  return { tree, ids };
}

/** Whether a map of the tree shows each player what they remember themselves: then every page that draws veils is handed a form of its own. */
const ownMemories = (tree: WorldMapTree): boolean => tree.levels.some((level) => level.veil?.memory !== undefined && 'own' in level.veil.memory.memories);

/** A page's form of the world map as last built, and what it was built of: it stands while each of those reads the same. */
interface Built {
  readonly asked: NamedTree;
  readonly file: WorldMapFile | null | undefined;
  readonly same: readonly (() => boolean)[];
}

/**
 * The campaign's world map as players are sent it, with every map its GM's pins lead into: each
 * image by hash with its size in pixels (`MapImages`), as its tile pyramid for a page that draws one
 * and as one image for any other, and each map whose players' view hides anything with its veil
 * (`VeilArts`: its fog picture and the viewer's memory) for a page that draws veils, left out for any
 * other. Which maps they are is asked once and again after `forget`; an image is read once per form
 * and kept while its file stays as it is, and only once a page reaches its map. A page's form is the
 * same object while nothing it is built of changed, so a book compares it at no cost.
 */
export class WorldMaps {
  private readonly tree: AskedAnswer<NamedTree | 'no-image' | null>;
  private readonly images: MapImages;
  private readonly veils: VeilArts;
  private readonly built = new Map<string, Built>();
  /** The forms asked for since the last `settle`. */
  private asked = new Set<string>();
  /** The reason last given by `newProblem`. */
  private told: WorldMapProblem | null = null;

  constructor(ports: WorldMapPorts) {
    this.tree = new AskedAnswer(async () => named(await ports.source()), null, () => ports.read());
    this.images = new MapImages({ stat: (path) => ports.stat(path), readImage: (path) => ports.readImage(path), stored: ports.stored, read: () => ports.read() });
    this.veils = new VeilArts({ ...(ports.readFogPicture !== undefined && { readFogPicture: (path: string) => ports.readFogPicture!(path) }), drawLights: ports.drawLights, stored: ports.stored, read: () => ports.read() });
  }

  /**
   * The world map in `form`, with the maps whose players' view hides anything and their veils as
   * `viewer` sees them where one is given (a page that draws veils), else without them: null for none,
   * undefined while it is being looked up or read (`read` hears when it has been).
   */
  get(form: MapForm = 'tiles', viewer?: string): WorldMapFile | null | undefined {
    const asked = this.tree.get();
    if (asked === undefined) return undefined;
    if (asked === null || asked === 'no-image') {
      this.images.keepOnly(new Set());
      return null;
    }
    this.images.keepOnly(new Set(asked.tree.levels.map((level) => level.image)));
    const key = `${form}\n${viewer === undefined ? '' : ownMemories(asked.tree) ? `:${viewer}` : ':'}`;
    this.asked.add(key);
    const last = this.built.get(key);
    if (last?.asked === asked && last.same.every((same) => same())) return last.file;
    const same: (() => boolean)[] = [];
    const image = (path: string): MapImage | null | undefined => {
      const found = this.images.get(path, form);
      same.push(() => this.images.get(path, form) === found);
      return found;
    };
    const art = (veil: WorldMapVeil, remembered: Remembered | null): VeilArt | undefined => {
      const found = this.veils.of(veil, remembered);
      same.push(() => this.veils.of(veil, remembered) === found);
      return found;
    };
    const { fogEdge } = asked.tree;
    const file = worldMapOf(asked.tree, asked.ids, { image, ...(viewer !== undefined && { veils: { viewer, art } }), ...(fogEdge !== undefined && { fogEdge }) });
    this.built.set(key, { asked, file, same });
    return file;
  }

  /** Whether an animated map among those last asked for is still without its still: a page is handed the maps so meanwhile, a saved book is not. */
  get takesStills(): boolean {
    return this.images.takesStills;
  }

  /** The forms of the pages at the table were all built: what none of them holds any more is let go of. */
  settle(): void {
    if (this.tree.get() === undefined) return;
    this.veils.settle();
    for (const key of [...this.built.keys()]) if (!this.asked.has(key)) this.built.delete(key);
    this.asked = new Set();
  }

  /**
   * Why the world map chosen or its own image cannot be sent, or null where it can, none is chosen,
   * or it is still being read: the maps it leads into are left out without a word, the world map never.
   */
  problem(): WorldMapProblem | null {
    const asked = this.tree.get();
    if (asked === 'no-image') return asked;
    const root = asked?.tree.levels.find((level) => level.key === asked.tree.root);
    return root === undefined ? null : this.images.problemOf(root.image);
  }

  /** Why the world map cannot be sent, where that is another reason than `newProblem` last gave; else null: the GM is told each reason once in a row. */
  newProblem(): WorldMapProblem | null {
    const problem = this.problem();
    const told = problem === this.told ? null : problem;
    this.told = problem;
    return told;
  }

  /** No page holds the maps as images any more: what was made only for such pages is let go of. */
  releaseWhole(): void {
    this.images.releaseWhole();
  }

  /** Reads every image again: the store may no longer keep one players were sent. */
  forgetImages(): void {
    this.images.clear();
    this.veils.clear();
  }

  /** Asks again which maps are shown: the campaign, its world map, a scene's pins or a map's artwork may be another now. A file already read is not read again. */
  forget(): void {
    this.tree.forget();
  }
}
