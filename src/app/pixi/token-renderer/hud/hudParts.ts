import type { Point } from '../../../types/visionTypes';
import type { Box } from '../../../vision/polygonBounds';
import type { PartBox } from '../../utils/uiParts';
import type { NameField } from './nameField';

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

/** What the tokens' HUDs tell and hear of each other while they share a room (`HudRoom`). */
export interface HudInRoom {
  /** How far its art reaches from its middle, in world units. */
  artRadius(): number;
  /** Its name and bars as they hang below it with nobody there; null for a token without. */
  stackBox(): Box | null;
  /** Another token stands where they would hang, or no longer does: the bars stand thin at the foot of its own cell meanwhile. `y` is where it stands on the map. */
  setCrowded(crowded: boolean, y: number): void;
  /** Another token lies on top of it, or no longer does: the one on top names the two. */
  setUnder(under: boolean): void;
}
