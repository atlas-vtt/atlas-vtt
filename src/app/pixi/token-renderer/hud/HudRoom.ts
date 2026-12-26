import type { Point } from '../../../types/visionTypes';
import type { Box } from '../../../vision/polygonBounds';
import type { HudInRoom } from './hudParts';

/** The tokens settle this long before who stands below whom is worked out anew. */
const SETTLE_MS = 140;
/** A resting stack that lies this far on another token's art is in its way, as a share of the stack. */
const IN_THE_WAY = 0.22;
export interface HudRoomDeps {
  ui(tokenId: string): HudInRoom | undefined;
  /** Where a token is drawn; null for one that is not, or that is hidden here. */
  position(tokenId: string): Point | null;
  /** The tokens drawn where `box` is, with their UI. */
  touching(box: Box): readonly string[];
  /** Every token on the map. */
  all(): readonly string[];
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) * Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));

/**
 * The room the tokens' HUDs share at rest. A token's bars never lie on the face of a token right below:
 * they stay in its own cell, thin, without the name. Nothing else of a token's HUD depends on who stands near it.
 */
export class HudRoom {
  private timer: number | null = null;

  constructor(private readonly deps: HudRoomDeps) {}

  /** Tokens moved, came, went or changed: who stands right below whom is worked out once they settle. */
  changed(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.makeRoomBelow();
    }, SETTLE_MS);
  }

  destroy(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
  }

  private makeRoomBelow(): void {
    for (const id of this.deps.all()) {
      const ui = this.deps.ui(id);
      const at = this.deps.position(id);
      const stack = ui?.stackBox();
      if (!ui || !at || !stack) continue;
      const box: Box = { minX: at.x + stack.minX, minY: at.y + stack.minY, maxX: at.x + stack.maxX, maxY: at.y + stack.maxY };
      const size = (box.maxX - box.minX) * (box.maxY - box.minY);
      const crowded = size > 0 && this.deps.touching(box).some((other) => {
        const place = other === id ? null : this.deps.position(other);
        const radius = this.deps.ui(other)?.asNeighbour(0, 0).radius ?? 0;
        if (!place || place.y <= at.y) return false;
        return overlap(box, { minX: place.x - radius, minY: place.y - radius, maxX: place.x + radius, maxY: place.y + radius }) > size * IN_THE_WAY;
      });
      ui.setCrowded(crowded, at.y);
    }
  }
}
