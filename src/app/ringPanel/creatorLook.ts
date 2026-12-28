import type { TokenPreview, TokenPreviewPatch } from '../packages/components/asset-manager/token-creator/types';
import { lookWith, panelValueOf, ringSwitch, withShownBackground, type PanelChange, type PanelValue } from './ringPanelModel';
import { vellumToMake } from '../tokenLooks/lookVellum';
import { arcOf } from '../tokenLooks/overArc';
import type { ShownRing } from '../tokenLooks/shownLook';

/**
 * What the panel shows of a card: with `auto`, the vellum that comes by itself, which is what the card shows. A
 * vellum that came with a ring is none on a card whose `ring` does not take it; left out, the card is taken as it is stored.
 */
export function previewPanelValue(preview: Pick<TokenPreview, 'look' | 'showRing'>, auto = false, ring?: Pick<ShownRing, 'background'> | null): PanelValue {
  const stored = panelValueOf(preview.look, preview.showRing);
  const value = ring === undefined ? stored : withShownBackground(stored, ring);
  return auto ? { ...value, background: vellumToMake(true, true) } : value;
}

/** A card changed by the panel: its look, and the ring switch older versions read, kept true to it. */
export function previewLookPatch(preview: Pick<TokenPreview, 'look' | 'showRing' | 'lastArc'>, change: PanelChange): TokenPreviewPatch {
  const arc = arcOf(preview.look?.over);
  const back = 'over' in change && change.over && !arc && preview.lastArc ? { arc: preview.lastArc } : change;
  const look = lookWith(preview.look, back);
  return { look, showRing: ringSwitch(look, preview.showRing), ...(arc && { lastArc: arc }) };
}
