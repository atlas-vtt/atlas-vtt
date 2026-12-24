import type { Viewport } from 'pixi-viewport';
import type { Point } from '../../../types/visionTypes';
import type { Box } from '../../../vision/polygonBounds';
import type { PanelRoom, TokenUIRenderer } from '../../TokenUIRenderer';
import type { Band } from './aboveHead';
import { panelPlace, type PanelNeighbour } from './panelPlace';

/** What the view keeps free at its edges, in screen pixels: its toolbars above and below, a margin beside. */
const MARGIN = { top: 60, bottom: 60, side: 10 } as const;
/** How far around its token a panel may reach, in screen pixels: who stands further off is not asked. */
const REACH = 420;
/** The tokens settle this long before who stands below whom is worked out anew. */
const SETTLE_MS = 140;
/** A resting stack that lies this far on another token's art is in its way, as a share of the stack. */
const IN_THE_WAY = 0.22;
/** How far to either side a name may meet a neighbour, and what it keeps from one, in screen pixels. */
const NAME = { reach: 140, gap: 4 } as const;

export interface HudRoomDeps {
  viewport: Viewport;
  ui(tokenId: string): TokenUIRenderer | undefined;
  /** Where a token is drawn; null for one that is not, or that is hidden here. */
  position(tokenId: string): Point | null;
  /** The tokens drawn where `box` is, with their UI. */
  touching(box: Box): readonly string[];
  /** Whether a finger works the panels: a tablet's bar of actions stands over the token. */
  finger(): boolean;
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
 * The room the tokens' HUDs share. A panel opens where it covers the least of the tokens around it
 * (`panelPlace`), and what hangs below the ones it still lies on gives way while it is open. At
 * rest, a token's bars never lie on the face of a token right below: they go over its own head with its
 * name, or, where that is taken, tuck in on its own art, and a name ends where a neighbour begins.
 */
export class HudRoom {
  /** Who gave way to which token's panel. */
  private readonly aside = new Map<string, readonly string[]>();
  private timer: number | null = null;

  constructor(private readonly deps: HudRoomDeps) {}

  /** Finds the place for `tokenId`'s panel and has the ones under it give way; the way it moves from under its token. */
  open(tokenId: string, room: PanelRoom): Point {
    const at = this.deps.position(tokenId);
    if (!at) return { x: 0, y: 0 };
    const pixel = 1 / (this.deps.viewport.scale.x || 1);
    const reach = REACH * pixel;
    const near = this.deps.touching({ minX: at.x - reach, minY: at.y - reach, maxX: at.x + reach, maxY: at.y + reach });
    const neighbours = new Map<string, PanelNeighbour>();
    for (const id of near) {
      const place = id === tokenId ? null : this.deps.position(id);
      const ui = place && this.deps.ui(id);
      if (ui) neighbours.set(id, ui.asNeighbour(place.x - at.x, place.y - at.y));
    }
    const shift = panelPlace({ ...room, neighbours: [...neighbours.values()], view: this.view(at, pixel), pixel, keepBelow: this.deps.finger() });
    const top = room.radius + room.clearance + shift.y;
    const box: Box = { minX: shift.x - room.halfWidth, maxX: shift.x + room.halfWidth, minY: top, maxY: top + room.height };
    this.release(tokenId);
    const covered = [...neighbours].filter(([, { below }]) => below !== null && overlap(box, below) > 0).map(([id]) => id);
    this.aside.set(tokenId, covered);
    for (const id of covered) this.deps.ui(id)?.setAside(true);
    return shift;
  }

  /** `tokenId`'s panel closed: whoever gave way to it alone comes back. */
  close(tokenId: string): void {
    this.release(tokenId);
  }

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
    this.aside.clear();
  }

  private release(tokenId: string): void {
    const were = this.aside.get(tokenId) ?? [];
    this.aside.delete(tokenId);
    const still = new Set([...this.aside.values()].flat());
    for (const id of were) if (!still.has(id)) this.deps.ui(id)?.setAside(false);
  }

  private settle(): void {
    // Each step reads what the one before settled for every token
    this.tuckIn();
    for (const id of this.deps.all()) this.raise(id);
    for (const id of this.deps.all()) this.makeRoomForName(id);
  }

  /** A resting name is cut to what the tokens and names beside it leave free. */
  private makeRoomForName(id: string): void {
    const ui = this.deps.ui(id);
    const at = this.deps.position(id);
    const band = ui?.nameBand();
    if (!ui || !at || !band) return;
    const pixel = 1 / (this.deps.viewport.scale.x || 1);
    const own = ui.asNeighbour(0, 0).radius;
    const reach = Math.max(NAME.reach * pixel, 4 * own);
    const gap = NAME.gap * pixel;
    let room = 2 * reach;
    for (const other of this.deps.touching({ minX: at.x - reach, maxX: at.x + reach, minY: at.y + band.minY, maxY: at.y + band.maxY })) {
      const place = other === id ? null : this.deps.position(other);
      const otherUI = place && this.deps.ui(other);
      // Two tokens on one spot share it: neither name gives way
      if (!otherUI || Math.abs(place.x - at.x) < own) continue;
      room = Math.min(room, nameRoomBeside({ x: Math.abs(place.x - at.x), y: place.y - at.y }, band, otherUI.asNeighbour(0, 0).radius, otherUI.nameBand(), gap));
    }
    ui.setNameRoom(Math.max(0, room));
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

  /** What the view shows of the map from `at`, less its toolbars. */
  private view(at: Point, pixel: number): Box {
    const { left, top, right, bottom } = this.deps.viewport;
    return { minX: left + MARGIN.side * pixel - at.x, maxX: right - MARGIN.side * pixel - at.x, minY: top + MARGIN.top * pixel - at.y, maxY: bottom - MARGIN.bottom * pixel - at.y };
  }
}
