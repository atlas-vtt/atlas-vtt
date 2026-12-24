import type { BookQuest } from '../../protocol/index.ts';
import { QuestPlaces } from './questPlaces.ts';
import type { WorldMaps } from './worldMap.ts';
import type { WorldMapSign } from './worldMapGate.ts';
import type { WorldMapSigns } from './worldMapSigns.ts';
import type { WorldMapFile } from './worldMapLevels.ts';

/** What a page said it draws of the book's maps (`book-parts`): their tile pyramids, and their veils. */
export interface PageDraws {
  readonly tiles: boolean;
  readonly fog: boolean;
}

/**
 * The world map as each page is handed it, as that page last said it draws the book's maps since it
 * reached the GM (`draws`; a page that said nothing gets the oldest form): a page that draws their
 * tile pyramids gets them so, as it gets the table's map, any other each map as one image, which is
 * made only while such a page is at the table and let go of once none is. A page that draws veils
 * gets the maps whose players' view hides anything with their veils, as its player sees them; any
 * other page gets none of them. Each player is handed only what was built for their page's form,
 * and their quests are placed by the pins of that form alone.
 */
export class WorldMapForms {
  private readonly said = new Map<string, PageDraws>();
  /** What each player is handed: built for the form their page last said, at the last `read` all were built. */
  private handed = new Map<string, WorldMapFile | null>();
  private readonly quests = new Map<string, QuestPlaces>();

  constructor(private readonly maps: WorldMaps, private readonly signs: WorldMapSigns) {}

  /** A page said what it draws of the book's maps: true where that changes what it is handed, which it is not handed until built anew. Building costs, so another word than its last counts only where it `may`. */
  draws(player: string, draws: PageDraws, may: () => boolean = () => true): boolean {
    const last = this.said.get(player);
    if ((last?.tiles === draws.tiles && last.fog === draws.fog) || !may()) return false;
    this.said.set(player, draws);
    this.handed.delete(player);
    return true;
  }

  /** The player's page left, or reached the GM anew and is to say again what it draws. */
  left(player: string): void {
    this.said.delete(player);
    this.handed.delete(player);
    this.quests.delete(player);
  }

  /** Every page is to say again what it draws: the GM reached the table anew. */
  reset(): void {
    this.said.clear();
    this.handed.clear();
  }

  /**
   * Builds the world map in the form each page of the players `online` draws, and once every one is
   * built hands each player theirs with its signs (found as `found` says, ticked then where `ticks`): true then, false while a
   * form is still being read, so a page gets what changed with its maps in one go. While no page
   * draws images, what was made only for such pages is let go of, and what no page holds any more.
   */
  read(online: ReadonlySet<string>, found: ReadonlyMap<string, string>, ticks = true): boolean {
    const built = new Map<string, WorldMapFile | null | undefined>();
    // The tile form is built for no page too: the GM is told at once when the world map's image cannot be sent.
    let ready = this.maps.get('tiles') !== undefined;
    for (const player of online) {
      const said = this.said.get(player);
      const file = said?.tiles === true ? this.maps.get('tiles', said.fog ? player : undefined) : this.maps.get('whole');
      ready &&= file !== undefined;
      built.set(player, file);
    }
    if ([...online].every((player) => this.said.get(player)?.tiles === true)) this.maps.releaseWhole();
    this.maps.settle();
    if (!ready) return false;
    this.handed = new Map([...built].map(([player, file]) => [player, this.signs.of(file ?? null, found, ticks)]));
    return true;
  }

  /** What `player` is handed: undefined until it is built for the form their page draws. */
  of(player: string): WorldMapFile | null | undefined {
    return this.handed.get(player);
  }

  /** The maps `player` is handed, by what a pin says it lies on: the world map itself has no id (`undefined`), those it leads into have theirs. Empty for a player without a world map, undefined until it is built. */
  idsOf(player: string): ReadonlySet<string | undefined> | undefined {
    const file = this.handed.get(player);
    return file === undefined ? undefined : new Set(file === null ? [] : [undefined, ...(file.map.maps ?? []).map(({ id }) => id)]);
  }

  /** The quests as `player` is sent them: each placed where a pin of the maps they are handed places it, else nowhere. */
  questsOf(player: string, quests: readonly BookQuest[]): readonly BookQuest[] {
    let places = this.quests.get(player);
    if (places === undefined) {
      places = new QuestPlaces();
      this.quests.set(player, places);
    }
    return places.of(quests, this.handed.get(player)?.questPlaces);
  }

  /** The readable pin `player` knows as `alias` on the maps they are handed; null for any other. */
  signOf(alias: string, player: string): WorldMapSign | null {
    const file = this.handed.get(player);
    return file == null ? null : this.signs.sign(file, alias);
  }
}
