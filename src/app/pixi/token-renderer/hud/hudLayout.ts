import { barDimensions } from '../../../styles/designTokens';
import { NAMEPLATE_COVER, NAMEPLATE_HEIGHT } from '../tokenSizing';
import type { PartBox } from '../../utils/uiParts';
import type { NameField } from './nameField';
import { PANEL, panelHalfWidth, panelRowHeight } from './panelSize';

/**
 * Where the parts of a token's HUD stand below the token, in UI units from the middle of its bottom
 * edge. At rest the nameplate lies on the token's lower edge with the bars under it. On a token that is
 * hovered or selected they stay there: the bars grow down from where they are, and a panel comes up behind
 * name and bars (`PANEL`), whose face takes the nameplate's place.
 */

/** From the token's edge, or the nameplate under it, to the first bar. */
const FIRST_BAR_GAP = 2;
/** A resting bar as it is seen: it lies in the middle of its place. */
export const RESTING_BAR_HEIGHT = 8.5;

export interface HudInput {
  bars: number;
  /** How much larger than its usual size the nameplate is drawn, to be read from far; 0 for a token without a name. */
  name: number;
  /** Half the nameplate's width as it is drawn, in UI units: a panel has room for it. */
  nameHalf: number;
  /** The name shows at rest, too. */
  restingName: boolean;
  /** 0 at rest, 1 for the panel of a hovered or selected token. */
  panel: number;
  /** 0 to 1: the panel has its - and + (the selected token's). */
  buttons: number;
  /** World units per UI unit now, and at rest. */
  scale: number;
  restingScale: number;
  /** The - and + are a finger's. */
  finger: boolean;
}

export interface HudLayout {
  /** The middle of the nameplate. */
  nameY: number;
  /** The top edge of each bar. */
  barTops: number[];
  /** The panel, where there is one to be: it needs a bar. */
  panel: PartBox | null;
  /** Where the name is written on it; null without a panel or a name. */
  field: NameField | null;
  /** Where the lowest part ends. */
  bottom: number;
}

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

export function hudLayout({ bars, name, nameHalf, restingName, panel, buttons, scale, restingScale, finger }: HudInput): HudLayout {
  const { height, gap } = barDimensions.token;
  // The name, and where the bars begin, keep their size and place on the map however large the UI grows
  const still = restingScale / scale;
  const plate = NAMEPLATE_HEIGHT * name * still;
  const plateBottom = name > 0 ? plate - NAMEPLATE_COVER * still : 0;
  const nameY = plateBottom - plate / 2;
  if (bars === 0) return { nameY, barTops: [], panel: null, field: null, bottom: restingName ? plateBottom : 0 };

  // The upper edge of the first bar as it is seen, which the panel's keeps
  const inset = (height - RESTING_BAR_HEIGHT) / 2;
  const seenAt = (edge: number): number => edge + (FIRST_BAR_GAP + inset) * still;
  const firstRest = seenAt(restingName ? plateBottom : 0) - inset;
  const firstRow = seenAt(plateBottom);
  const row = mix(PANEL.row, panelRowHeight(finger), buttons);
  const barTops = Array.from({ length: bars }, (_, i) =>
    mix(firstRest + i * (height + gap) * still, firstRow + i * (row + PANEL.rowGap) + (row - PANEL.row) / 2, panel));
  // The name's field stands as far from the panel's edge as from the first bar, the name in its middle
  const around = Math.max(firstRow - plateBottom, PANEL.aroundName);
  const fieldFoot = firstRow - around;
  const fieldTop = 2 * nameY - fieldFoot;
  const top = name > 0 ? fieldTop - around : firstRow - PANEL.paddingTop;
  const panelBottom = firstRow + bars * row + (bars - 1) * PANEL.rowGap + PANEL.paddingBottom;
  const half = Math.max(panelHalfWidth(finger, buttons), name > 0 ? nameHalf + around : 0);
  const fieldHeight = fieldFoot - fieldTop;
  const corner = Math.min(PANEL.corner - around, fieldHeight - PANEL.leastCorner);
  return {
    nameY,
    barTops,
    panel: { x: -half, y: top, width: 2 * half, height: panelBottom - top },
    field: name > 0 ? {
      x: around - half, y: fieldTop, width: 2 * (half - around), height: fieldHeight,
      corner, footCorner: Math.min(corner, Math.max(PANEL.leastCorner, fieldHeight - corner)),
    } : null,
    bottom: mix(firstRest + (bars - 1) * (height + gap) * still + height, panelBottom, panel),
  };
}
