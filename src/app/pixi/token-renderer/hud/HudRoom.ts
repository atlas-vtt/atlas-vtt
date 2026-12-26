import type { Box } from '../../../vision/polygonBounds';
import type { HudInRoom } from './hudParts';

/** The tokens settle this long before who stands below whom is worked out anew. */
const SETTLE_MS = 140;
/** A resting stack that lies this far on another token's art is in its way, as a share of the stack. */
const IN_THE_WAY = 0.22;
/** Tokens whose middles are nearer than this lie on top of one another, as a share of the smaller one's half. */
const STACKED = 1;

/** A token as its view shows it: where it is drawn, and its HUD. One the viewer does not see is none of these: its place would tell of it. */
export interface TokenInRoom {
  readonly ui: HudInRoom;
  readonly x: number;
  readonly y: number;
  /** Its place in the pile it lies in: the higher one lies on top. */
  readonly place: number;
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) * Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));

const boxAbout = ({ x, y }: TokenInRoom, { minX, maxX, minY, maxY }: Box): Box => ({ minX: x + minX, maxX: x + maxX, minY: y + minY, maxY: y + maxY });

/** The art of `tokens` by the squares of the map it lies in, so that who lies in a box is found without asking all of them. */
class ArtOnMap {
  private readonly squares = new Map<string, TokenInRoom[]>();
  private readonly side: number;

  constructor(tokens: readonly TokenInRoom[]) {
    // The usual token's size: one dragon would else put a whole party into one square
    const radii = tokens.map(({ ui }) => ui.artRadius()).sort((a, b) => a - b);
    this.side = Math.max(1, 2 * (radii[radii.length >> 1] ?? 0));
    for (const token of tokens) {
      for (const key of this.keysIn(this.boxOf(token))) {
        const square = this.squares.get(key);
        if (square) square.push(token);
        else this.squares.set(key, [token]);
      }
    }
  }

  boxOf(token: TokenInRoom): Box {
    const radius = token.ui.artRadius();
    return boxAbout(token, { minX: -radius, maxX: radius, minY: -radius, maxY: radius });
  }

  /** Whether any token in `box` answers `test`. */
  some(box: Box, test: (token: TokenInRoom) => boolean): boolean {
    return this.keysIn(box).some((key) => this.squares.get(key)?.some(test) ?? false);
  }

  private keysIn({ minX, maxX, minY, maxY }: Box): string[] {
    const at = (value: number): number => Math.floor(value / this.side);
    const keys: string[] = [];
    for (let x = at(minX); x <= at(maxX); x++) for (let y = at(minY); y <= at(maxY); y++) keys.push(`${x}|${y}`);
    return keys;
  }
}

const liesOn = (top: TokenInRoom, token: TokenInRoom): boolean =>
  top.place > token.place && Math.hypot(top.x - token.x, top.y - token.y) < STACKED * Math.min(top.ui.artRadius(), token.ui.artRadius());

/**
 * The room the tokens' HUDs share at rest. A token's bars never lie on the face of a token right below:
 * they stay in its own cell, thin, without the name. Of tokens on top of one another the top one has a name. Nothing else of a token's HUD depends on who stands near it.
 */
export class HudRoom {
  private timer: number | null = null;
  /** When the last of them changed. */
  private changedAt = 0;

  /** `tokens`: those the viewer of the HUDs sees. */
  constructor(private readonly tokens: () => readonly TokenInRoom[]) {}

  /** Tokens moved, came, went or changed: who stands right below whom is worked out once they settle. */
  changed(): void {
    this.changedAt = performance.now();
    if (this.timer === null) this.wait(SETTLE_MS);
  }

  /** One timer for however many changes: a drag tells of one for every token and frame. */
  private wait(ms: number): void {
    this.timer = window.setTimeout(() => {
      this.timer = null;
      const left = this.changedAt + SETTLE_MS - performance.now();
      if (left > 1) this.wait(left);
      else this.makeRoomBelow();
    }, ms);
  }

  destroy(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  private makeRoomBelow(): void {
    const tokens = this.tokens();
    const art = new ArtOnMap(tokens);
    for (const token of tokens) {
      token.ui.setUnder(art.some(art.boxOf(token), (other) => liesOn(other, token)));
      const stack = token.ui.stackBox();
      if (!stack) continue;
      const box = boxAbout(token, stack);
      const size = (box.maxX - box.minX) * (box.maxY - box.minY);
      token.ui.setCrowded(size > 0 && art.some(box, (other) => other.y > token.y && overlap(box, art.boxOf(other)) > size * IN_THE_WAY), token.y);
    }
  }
}
