import type { Viewport } from 'pixi-viewport';
import type { Point } from '../../../types/visionTypes';
import type { Box } from '../../../vision/polygonBounds';
import type { Band } from './aboveHead';
import type { HudInRoom } from './hudParts';

/** The tokens settle this long before who stands below whom is worked out anew. */
const SETTLE_MS = 140;
/** A resting stack that lies this far on another token's art is in its way, as a share of the stack. */
const IN_THE_WAY = 0.22;
/** How far to either side a name may meet a neighbour, and what it keeps from one, in screen pixels. */
const NAME = { reach: 140, gap: 4 } as const;

export interface HudRoomDeps {
  viewport: Viewport;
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

/** How wide a name in `band` may be, centred, before it meets a token of `radius` at `at` from it, or, halfway between them, that token's own name. */
export function nameRoomBeside(at: Point, band: Band, radius: number, otherName: Band | null, gap: number): number {
  const nearest = Math.max(band.minY, Math.min(band.maxY, at.y));
  const chord = Math.sqrt(Math.max(0, radius ** 2 - (nearest - at.y) ** 2));
  const beside = chord > 0 ? 2 * (at.x - chord - gap) : Infinity;
  const meets = otherName !== null && at.y + otherName.minY < band.maxY && band.minY < at.y + otherName.maxY;
  return Math.min(beside, meets ? at.x - gap : Infinity);
}

/**
 * The room the tokens' HUDs share at rest. A token's bars never lie on the face of a token right below:
 * they go over its own head with its name, or, where that is taken, tuck in on its own art, and a name
 * ends where a neighbour begins.
 */
export class HudRoom {
  private timer: number | null = null;

  constructor(private readonly deps: HudRoomDeps) {}

  /** Tokens moved, came, went or changed, or the zoom did: who stands right below whom is worked out once they settle. */
  changed(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.settle();
    }, SETTLE_MS);
  }

  destroy(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
  }

  private settle(): void {
    // Each step reads what the one before settled for every token
    this.tuckIn();
    for (const id of this.deps.all()) this.raise(id);
    for (const id of this.deps.all()) this.makeRoomForName(id);
  }

  /** A resting name is cut to what the tokens and names beside it leave free, the same at every zoom; written larger from far, it may find less. */
  private makeRoomForName(id: string): void {
    const ui = this.deps.ui(id);
    if (!ui) return;
    const usual = this.nameRoom(id, false, 1);
    const now = this.nameRoom(id, true, 1 / (this.deps.viewport.scale.x || 1));
    if (usual !== null && now !== null) ui.setNameRoom(usual, now);
  }

  /** The room for a token's name, in world units, `pixel` of them to one of the screen; null for a token without a name here. */
  private nameRoom(id: string, asWritten: boolean, pixel: number): number | null {
    const ui = this.deps.ui(id);
    const at = this.deps.position(id);
    const band = ui?.nameBand(asWritten);
    if (!ui || !at || !band) return null;
    const own = ui.asNeighbour(0, 0).radius;
    const reach = Math.max(NAME.reach * pixel, 4 * own);
    const gap = NAME.gap * pixel;
    let room = 2 * reach;
    for (const other of this.deps.touching({ minX: at.x - reach, maxX: at.x + reach, minY: at.y + band.minY, maxY: at.y + band.maxY })) {
      const place = other === id ? null : this.deps.position(other);
      const otherUI = place && this.deps.ui(other);
      // Two tokens on one spot share it: neither name gives way
      if (!otherUI || Math.abs(place.x - at.x) < own) continue;
      room = Math.min(room, nameRoomBeside({ x: Math.abs(place.x - at.x), y: place.y - at.y }, band, otherUI.asNeighbour(0, 0).radius, otherUI.nameBand(asWritten), gap));
    }
    return Math.max(0, room);
  }

  private tuckIn(): void {
    for (const id of this.deps.all()) {
      const ui = this.deps.ui(id);
      const at = this.deps.position(id);
      const stack = ui?.untuckedBox();
      if (!ui || !at || !stack) continue;
      const box: Box = { minX: at.x + stack.minX, minY: at.y + stack.minY, maxX: at.x + stack.maxX, maxY: at.y + stack.maxY };
      const size = (box.maxX - box.minX) * (box.maxY - box.minY);
      const tucked = size > 0 && this.deps.touching(box).some((other) => {
        const place = other === id ? null : this.deps.position(other);
        const radius = this.deps.ui(other)?.asNeighbour(0, 0).radius ?? 0;
        if (!place || place.y <= at.y) return false;
        return overlap(box, { minX: place.x - radius, minY: place.y - radius, maxX: place.x + radius, maxY: place.y + radius }) > size * IN_THE_WAY;
      });
      ui.setTucked(tucked);
    }
  }

  /** A token's name and bars may stand over its head where nobody's art, name or bars are. */
  private raise(id: string): void {
    const ui = this.deps.ui(id);
    const at = this.deps.position(id);
    const band = ui?.bandAboveHead();
    if (!ui || !at || !band) {
      ui?.setRoomAbove(false);
      return;
    }
    const half = ui.asNeighbour(0, 0).radius;
    const plate: Box = { minX: -half, maxX: half, ...band };
    ui.setRoomAbove(!this.deps.touching({ minX: at.x - half, maxX: at.x + half, minY: at.y + band.minY, maxY: at.y + band.maxY }).some((other) => {
      const place = other === id ? null : this.deps.position(other);
      const taken = place && this.deps.ui(other)?.asNeighbour(place.x - at.x, place.y - at.y);
      if (!taken) return false;
      const { x, y, radius, below } = taken;
      return overlap(plate, { minX: x - radius, maxX: x + radius, minY: y - radius, maxY: y + radius }) > 0 || (below !== null && overlap(plate, below) > 0);
    }));
  }
}
