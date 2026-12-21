import type { PageTurn, TurnSlot } from '../../read/pageTurn';

/**
 * Where the parts of a turning leaf stand in the spread's layer, in CSS pixels: the hinge it turns about, its two
 * faces, the page that lies still where it lands and the pages its shadow falls on. The leaf lies on the side `side`
 * of its hinge at angle 0 and on the other side at 180; a turn runs from `from` to `to`. Over two pages the leaf turns
 * over the spine onto the other page; one page turns about its left edge only as far as edge on, since beside it lies
 * no page to land on. Pure.
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The spread's layer: its slots' size, the gap of the spine between two slots and the size of each page shown. */
export interface SlotGeometry {
  readonly slotWidth: number;
  readonly slotHeight: number;
  readonly spine: number;
  readonly pageSize: (page: number) => { readonly width: number; readonly height: number };
}

/** A face of the leaf, in the leaf's own frame (x from the hinge); `page` null: plain paper. */
export interface LeafFace {
  readonly page: number | null;
  readonly box: Box;
}

/** 0: lying on its first side; 90: standing on its hinge, edge on; 180: lying on the other side. */
export type LeafAngle = 0 | 90 | 180;

export interface LeafPlan {
  /** The hinge's x in the layer. */
  readonly hinge: number;
  readonly height: number;
  /** 1: the leaf lies right of its hinge at angle 0, -1: left of it. */
  readonly side: 1 | -1;
  readonly from: LeafAngle;
  readonly to: LeafAngle;
  /** Seen at angle 0, and at 180; `null`: the leaf never turns past upright. */
  readonly faceAt0: LeafFace;
  readonly faceAt180: LeafFace | null;
  /** The page of the view before lying still where the leaf lands, in the layer. */
  readonly under: { readonly page: number; readonly box: Box } | null;
  /** The pages under the leaf near angle 0 and near 180, where its shadow falls. */
  readonly shadowAt0: Box | null;
  readonly shadowAt180: Box | null;
  /** The leaf leaves the view or comes into it: it fades as it stands up. */
  readonly fades: boolean;
  /** The real slot the leaf lands on, hidden until it lies there. */
  readonly hides: TurnSlot | null;
}

function slotLeft(slot: TurnSlot, geometry: SlotGeometry): number {
  return slot === 'right' ? geometry.slotWidth + geometry.spine : 0;
}

/** Where `page` stands in `slot`: against the spine in a spread, in the middle alone. */
function pageBox(slot: TurnSlot, page: number, geometry: SlotGeometry): Box {
  const { width, height } = geometry.pageSize(page);
  const inSlot = slot === 'left' ? geometry.slotWidth - width : slot === 'right' ? 0 : (geometry.slotWidth - width) / 2;
  return { left: slotLeft(slot, geometry) + inSlot, top: (geometry.slotHeight - height) / 2, width, height };
}

/** A face's box in the leaf's frame: from the spine's edge outward on `side`, at the page's own height. */
function faceBox(page: number | null, other: number | null, side: 1 | -1, offset: number, geometry: SlotGeometry): Box {
  const sized = page ?? other;
  const { width, height } = sized === null ? { width: geometry.slotWidth, height: geometry.slotHeight } : geometry.pageSize(sized);
  return { left: side === 1 ? offset : -offset - width, top: (geometry.slotHeight - height) / 2, width, height };
}

/** The leaf's width from its hinge to its free edge. */
export function leafReach(plan: LeafPlan): number {
  const faces = plan.faceAt180 ? [plan.faceAt0, plan.faceAt180] : [plan.faceAt0];
  return Math.max(...faces.map(({ box }) => Math.max(Math.abs(box.left), Math.abs(box.left + box.width))));
}

/** The box in the layer of the pages the leaf turns over: the one it lifts off and, past upright, the one it lands on. */
export function leafPages(plan: LeafPlan): Box {
  const { box } = plan.faceAt0;
  const back = plan.faceAt180?.box;
  const near = [plan.hinge + box.left, plan.hinge + box.left + box.width];
  const far = back ? [plan.hinge - back.left - back.width, plan.hinge - back.left] : [];
  const top = Math.min(box.top, plan.faceAt180?.box.top ?? box.top);
  const xs = [...near, ...far];
  return { left: Math.min(...xs), top, width: Math.max(...xs) - Math.min(...xs), height: plan.height - 2 * top };
}

const boxOf = (slot: TurnSlot, page: number | null, geometry: SlotGeometry): Box | null => (page === null ? null : pageBox(slot, page, geometry));

export function leafPlan(turn: PageTurn, geometry: SlotGeometry): LeafPlan {
  const height = geometry.slotHeight;
  if (turn.layout === 'spread') {
    const side = turn.direction === 1 ? 1 : -1;
    const start: TurnSlot = side === 1 ? 'right' : 'left';
    const land: TurnSlot = side === 1 ? 'left' : 'right';
    const half = geometry.spine / 2;
    return {
      hinge: geometry.slotWidth + half,
      height,
      side,
      from: 0,
      to: 180,
      faceAt0: { page: turn.front, box: faceBox(turn.front, turn.back, side, half, geometry) },
      faceAt180: { page: turn.back, box: faceBox(turn.back, turn.front, side, half, geometry) },
      under: turn.under === null ? null : { page: turn.under, box: pageBox(land, turn.under, geometry) },
      shadowAt0: boxOf(start, turn.reveals, geometry),
      shadowAt180: boxOf(land, turn.under, geometry),
      fades: false,
      hides: land,
    };
  }
  // One page stands up on its left edge and fades going, or comes down from there back.
  const shown = turn.direction === 1 ? turn.front : turn.back;
  const hinge = shown === null ? 0 : pageBox('single', shown, geometry).left;
  return {
    hinge,
    height,
    side: 1,
    from: turn.direction === 1 ? 0 : 90,
    to: turn.direction === 1 ? 90 : 0,
    faceAt0: { page: shown, box: faceBox(shown, null, 1, 0, geometry) },
    faceAt180: null,
    under: turn.under === null ? null : { page: turn.under, box: pageBox('single', turn.under, geometry) },
    shadowAt0: boxOf('single', turn.direction === 1 ? turn.reveals : turn.under, geometry),
    shadowAt180: null,
    fades: true,
    hides: turn.lands,
  };
}
