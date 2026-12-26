import type { Point } from '../../../types/visionTypes';
import type { Box } from '../../../vision/polygonBounds';
import type { PartBox } from '../../utils/uiParts';
import type { NameField } from './nameField';

/** A stretch above and below a token's middle, in world units. */
export interface Band {
  readonly minY: number;
  readonly maxY: number;
}

/** The panel of the token that is selected alone, in UI units below the token's bottom edge. */
export interface SelectedPanel {
  readonly box: PartBox;
  /** Where its name is written; null without one. */
  readonly name: NameField | null;
  /** It is being written now. */
  readonly writing: boolean;
}

/** Where the bars and the wheels of each side hang from, in world units from the token's middle, and the scale of the wheels' anchors. */
export interface HudAnchors {
  readonly below: Point;
  readonly right: Point;
  readonly left: Point;
  readonly wheelScale: number;
  /** How far the selected token's panel is there, 0 to 1: closed while the token is held or dragged. */
  readonly open: number;
}

/** A token as something in the way of another's name and bars: its art, and what hangs below it at rest (null for nothing). In world units. */
export interface HudNeighbour {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly below: Box | null;
}

/**
 * What the tokens' HUDs tell and hear of each other while they share a room (`HudRoom`). Boxes and bands
 * are those of a name at its usual size, however large it is written on a map zoomed out: who gives way to
 * whom must not change with the zoom.
 */
export interface HudInRoom {
  asNeighbour(x: number, y: number): HudNeighbour;
  /** Its name and bars as they hang below it with nobody there; null for a token without. */
  stackBox(): Box | null;
  /** `asWritten`: at the size it has on this zoom. */
  nameBand(asWritten: boolean): Band | null;
  /** Another token stands where they would hang, or no longer does: the bars lie along the ring meanwhile. */
  setCrowded(crowded: boolean): void;
  /** `usual` is the room for a name at its usual size, `now` for one as large as it is written on this zoom. */
  setNameRoom(usual: number, now: number): void;
}
