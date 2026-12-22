import { isLit } from '../../online/gm/atlasLighting';
import { sceneWalls, type MapSize, type MoveContext } from '../../online/gm/moveCheck';
import { cameAlong, settled, wayRules, type Settled } from '../../online/gm/playerWays';
import { wayFrom, wayPath, wayTo, type Point, type WayStep } from '../../online/movement';
import type { ViewAtlasState } from '../../storeFactory';
import { levelObjects } from '../../levels/levelObjects';
import { followersOf } from '../../tokens/followers';
import { mapTokens } from '../../tokens/offMap';

/** Where a token is put down with a drop. */
interface Place extends Point {
  readonly id: string;
}

/**
 * The tokens that follow those the GM drags: they wait where they stand until the drop, then come
 * along behind on the way the GM took, bent round the walls between, and never through one. The way
 * is kept only for a token that has followers. Who comes is `cameAlong`'s rule.
 */
export class DragFollowers {
  private readonly ways = new Map<string, WayStep>();
  private context: MoveContext | null = null;

  /** A drag of `ids` begins. */
  begin(state: ViewAtlasState, map: MapSize | null, ids: readonly string[]): void {
    this.ways.clear();
    const tokens = mapTokens(levelObjects(state));
    const led = ids.filter((id) => followersOf(tokens, id, (token) => ids.includes(token.id)).length > 0);
    this.context = led.length === 0 ? null : { gm: true, scene: null, listedToken: () => undefined, ownerOf: () => undefined, tokens, map, walls: sceneWalls(levelObjects(state).walls, isLit(state), map) };
    for (const id of led) if (this.context !== null) this.ways.set(id, wayFrom(tokens[id]!, wayRules(this.context, state, tokens[id]!)));
  }

  /** A dragged token is at `at` now. */
  moved(state: ViewAtlasState, id: string, at: Point): void {
    const step = this.ways.get(id);
    const token = this.context?.tokens[id];
    if (step === undefined || token === undefined || this.context === null) return;
    this.ways.set(id, { at, way: wayTo(step.way, at, wayRules(this.context, state, token)) });
  }

  /** Where the followers of the tokens put down at `places` end. */
  drop(state: ViewAtlasState, places: readonly Place[]): Settled[] {
    const { context } = this;
    if (context === null) return [];
    const dragged = new Set(places.map(({ id }) => id));
    return places.flatMap((place) => {
      this.moved(state, place.id, place);
      const way = this.ways.get(place.id)?.way;
      const leader = context.tokens[place.id];
      if (way === undefined || leader === undefined) return [];
      return cameAlong(context, state, leader, wayPath(way), dragged).map((follower) => settled(context, state, follower));
    });
  }
}
