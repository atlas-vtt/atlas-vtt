import type { Point } from '../../../types/visionTypes';
import type { Box } from '../../../vision/polygonBounds';
import type { Band } from './aboveHead';
import type { PanelNeighbour } from './panelPlace';

/** Where the bars and the wheels of each side hang from, in world units from the token's middle, and the scale of the wheels' anchors. */
export interface HudAnchors {
  readonly below: Point;
  readonly right: Point;
  readonly left: Point;
  readonly wheelScale: number;
  /** How far the selected token's panel is there, 0 to 1: closed while the token is held or dragged. */
  readonly open: number;
}

/** The room a token's panel takes with its wheels, in world units (`panelPlace`). */
export interface PanelRoom {
  readonly radius: number;
  readonly clearance: number;
  readonly reachUp: number;
  readonly reachSide: number;
  readonly halfWidth: number;
  readonly height: number;
  readonly header: number;
  readonly wings: number;
}

/** What the tokens' HUDs tell and hear of each other while they share a room (`HudRoom`). */
export interface HudInRoom {
  asNeighbour(x: number, y: number): PanelNeighbour;
  untuckedBox(): Box | null;
  bandAboveHead(): Band | null;
  nameBand(): Band | null;
  setAside(aside: boolean): void;
  setTucked(tucked: boolean): void;
  setRoomAbove(free: boolean): void;
  setNameRoom(room: number): void;
}
