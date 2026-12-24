import { barDimensions } from '../../../styles/designTokens';
import { NAMEPLATE_COVER, NAMEPLATE_HEIGHT } from '../tokenSizing';
import type { PartBox } from '../../utils/uiParts';
import { PANEL, panelHalfWidth, panelRowHeight } from './panelSize';

/**
 * Where the parts of a token's HUD stand below the token, in UI units from the middle of its bottom
 * edge. At rest the nameplate lies on the token's lower edge with the bars under it. A token that is
 * hovered or selected has a panel clear of its art (`PANEL`). In between, as the UI grows and shrinks,
 * everything is on its way.
 */

/** From the token's edge, or the nameplate under it, to the first bar. */
const FIRST_BAR_GAP = 2;
/** From one bar's top to the next where they lie on the token's own art: they are slimmer there (`ResourceBarView`). */
const TUCKED_STEP = 8;
/** From the token's edge up to them: the token below has its rotate button there once it is selected, and they do not move for it. */
const TUCKED_FOOT = 6.5;
/** A slim bar as it is seen, which lies in the middle of its place. */
const SLIM_BAR = 6.5;
/** Between the name over a token's head and the bars under it. */
const ABOVE_GAP = 3;

export interface HudInput {
  bars: number;
  /** The panel has a name. */
  named: boolean;
  /** How much larger than the rest the resting nameplate is drawn, to be read from far; 0 where none shows. */
  restingName: number;
  /** 0 at rest, 1 for the panel of a hovered or selected token. */
  panel: number;
  /** 0 to 1: the panel has its - and + (the selected token's). */
  buttons: number;
  /** World units per UI unit now, and at rest. */
  scale: number;
  restingScale: number;
  /** The - and + are a finger's. */
  finger: boolean;
  /** From the token's edge to the panel, in UI units: clear of the selection's ring. */
  clearance: number;
  /** 0 to 1: another token stands right below, so at rest the bars lie on the token's own lower edge, without the name. */
  tuck: number;
  /** Or, where that is free, they stand over its head with the name, their foot here, in UI units from its lower edge; null for not. */
  above: number | null;
}

export interface HudLayout {
  /** The middle of the nameplate, or of the name on the panel. */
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

export function hudLayout({ bars, named, restingName, panel, buttons, scale, restingScale, finger, clearance, tuck, above }: HudInput): HudLayout {
  const { height, gap } = barDimensions.token;
  // However large the UI grows, the nameplate covers no more of the token than it does at rest
  const covered = NAMEPLATE_COVER * Math.min(1, restingScale / scale);
  const plateBottom = restingName > 0 ? NAMEPLATE_HEIGHT * restingName - covered : 0;
  const step = mix(height + gap, TUCKED_STEP, tuck);
  const first = mix(plateBottom + FIRST_BAR_GAP, -TUCKED_FOOT - height - (bars - 1) * TUCKED_STEP, tuck);
  // Over the head they are bars at rest however far the panel is: they go out there before they come up on it
  const share = above === null ? panel : 0;
  const slack = (height - SLIM_BAR) / 2;
  const restTops = Array.from({ length: bars }, (_, i) => (above === null ? first + i * step : above - SLIM_BAR - slack - (bars - 1 - i) * TUCKED_STEP));
  const restName = above === null ? plateBottom - (NAMEPLATE_HEIGHT * restingName) / 2 : above - aboveHeight(bars, restingName) + (NAMEPLATE_HEIGHT * restingName) / 2;
  if (bars === 0) return { nameY: restName, barTops: [], panel: null, bottom: above === null ? plateBottom : 0 };

  const top = clearance;
  const row = mix(PANEL.row, panelRowHeight(finger), buttons);
  const firstRow = top + PANEL.paddingTop + (named ? PANEL.nameRow + PANEL.nameGap : 0);
  const panelTops = restTops.map((_, i) => firstRow + i * (row + PANEL.rowGap) + (row - PANEL.row) / 2);
  const panelBottom = firstRow + bars * row + (bars - 1) * PANEL.rowGap + PANEL.paddingBottom;
  const half = panelHalfWidth(finger, buttons);
  return {
    nameY: mix(restName, top + PANEL.paddingTop + PANEL.nameRow / 2, share),
    barTops: restTops.map((rest, i) => mix(rest, panelTops[i]!, share)),
    panel: { x: -half, y: top, width: 2 * half, height: panelBottom - top },
    bottom: above === null ? mix(restTops[bars - 1]! + height, panelBottom, panel) : 0,
  };
}
