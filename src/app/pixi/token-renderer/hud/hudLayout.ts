import { barDimensions } from '../../../styles/designTokens';
import { NAMEPLATE_COVER, NAMEPLATE_HEIGHT } from '../tokenSizing';
import type { PartBox } from '../../utils/uiParts';
import { PANEL, panelHalfWidth, panelRowHeight } from './panelSize';

/**
 * Where the parts of a token's HUD stand below the token, in UI units from the middle of its bottom
 * edge. At rest the nameplate lies on the token's lower edge with the bars under it. On a token that is
 * hovered or selected they stay there: the bars grow down from where they are, and a panel comes up behind
 * name and bars (`PANEL`), whose face takes the nameplate's place. Only a token whose bars make room for
 * another right below has them come down to it.
 */

/** From the token's edge, or the nameplate under it, to the first bar. */
const FIRST_BAR_GAP = 2;
/** From one bar's top to the next where they lie on the token's own art: they are slimmer there (`ResourceBarView`). */
const TUCKED_STEP = 8;
/** From the token's edge up to them: the token below has its rotate button there once it is selected, and they do not move for it. */
const TUCKED_FOOT = 6.5;
/** A resting bar as it is seen, and one on its token's art: they lie in the middle of their place. */
export const RESTING_BAR_HEIGHT = 8.5;
export const SLIM_BAR = 6.5;
/** Between the name over a token's head and the bars under it. */
const ABOVE_GAP = 3;

export interface HudInput {
  bars: number;
  /** How much larger than its usual size the nameplate is drawn, to be read from far; 0 for a token without a name. */
  name: number;
  /** Half the nameplate's width as it is drawn, in UI units: a panel is never narrower. */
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
  /** 0 to 1: another token stands right below, so at rest the bars lie on the token's own lower edge, without the name. */
  tuck: number;
  /** Or, where that is free, they stand over its head with the name, their foot here, in UI units from its lower edge; null for not. */
  above: number | null;
}

export interface HudLayout {
  /** The middle of the nameplate. */
  nameY: number;
  /** The top edge of each bar. */
  barTops: number[];
  /** The panel, where there is one to be: it needs a bar. */
  panel: PartBox | null;
  /** Where the lowest part ends. */
  bottom: number;
}

/** How tall the name and `bars` bars over a token's head stand, in UI units. */
export function aboveHeight(bars: number, restingName: number): number {
  const stack = bars === 0 ? 0 : SLIM_BAR + (bars - 1) * TUCKED_STEP;
  return stack + NAMEPLATE_HEIGHT * restingName + (bars > 0 && restingName > 0 ? ABOVE_GAP : 0);
}

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

export function hudLayout({ bars, name, nameHalf, restingName, panel, buttons, scale, restingScale, finger, tuck, above }: HudInput): HudLayout {
  const { height, gap } = barDimensions.token;
  // The name, and where the bars begin, keep their size and place on the map however large the UI grows
  const still = restingScale / scale;
  const plate = NAMEPLATE_HEIGHT * name * still;
  const plateBottom = name > 0 ? plate - NAMEPLATE_COVER * still : 0;
  const plateY = plateBottom - plate / 2;
  // The upper edge of the first bar as it is seen, which the panel's keeps
  const inset = (height - RESTING_BAR_HEIGHT) / 2;
  const seenAt = (edge: number): number => edge + (FIRST_BAR_GAP + inset) * still;
  const hanging = seenAt(restingName ? plateBottom : 0) - inset;
  const step = mix((height + gap) * still, TUCKED_STEP, tuck);
  const first = mix(hanging, -TUCKED_FOOT - height - (bars - 1) * TUCKED_STEP, tuck);
  // Over the head they are bars at rest however far the panel is: they go out there before they come up on it
  const share = above === null ? panel : 0;
  const slack = (height - SLIM_BAR) / 2;
  const restTops = Array.from({ length: bars }, (_, i) => (above === null ? first + i * step : above - SLIM_BAR - slack - (bars - 1 - i) * TUCKED_STEP));
  const nameY = above === null ? plateY : above - aboveHeight(bars, restingName ? name * still : 0) + plate / 2;
  if (bars === 0) return { nameY, barTops: [], panel: null, bottom: above === null && restingName ? plateBottom : 0 };

  const row = mix(PANEL.row, panelRowHeight(finger), buttons);
  const firstRow = seenAt(plateBottom);
  const panelTops = restTops.map((_, i) => firstRow + i * (row + PANEL.rowGap) + (row - PANEL.row) / 2);
  const top = name > 0 ? plateBottom - plate - PANEL.overName : firstRow - PANEL.paddingTop;
  const panelBottom = firstRow + bars * row + (bars - 1) * PANEL.rowGap + PANEL.paddingBottom;
  const half = Math.max(panelHalfWidth(finger, buttons), name > 0 ? nameHalf : 0);
  return {
    nameY,
    barTops: restTops.map((rest, i) => mix(rest, panelTops[i]!, share)),
    panel: { x: -half, y: top, width: 2 * half, height: panelBottom - top },
    bottom: above === null ? mix(restTops[bars - 1]! + height, panelBottom, panel) : 0,
  };
}
