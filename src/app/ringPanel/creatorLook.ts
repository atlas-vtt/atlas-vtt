import type { TokenPreview, TokenPreviewPatch } from '../packages/components/asset-manager/token-creator/types';
import { lookWith, panelValueOf, ringSwitch, withShownBackground, type PanelChange, type PanelValue } from './ringPanelModel';
import { vellumToMake } from '../tokenLooks/lookVellum';

/**
 * What the panel shows of a card: with `auto`, the vellum that comes by itself, which is what the card shows. A card
 * that shows no ring (`framed` false) shows no vellum that came with one.
 */
export function previewPanelValue(preview: Pick<TokenPreview, 'look' | 'showRing'>, auto = false, framed = true): PanelValue {
  const value = withShownBackground(panelValueOf(preview.look, preview.showRing), framed);
  return auto ? { ...value, background: vellumToMake(true, true) } : value;
}

/** A card changed by the panel: its look, and the ring switch older versions read, kept true to it. */
export function previewLookPatch(preview: Pick<TokenPreview, 'look' | 'showRing'>, change: PanelChange): TokenPreviewPatch {
  const look = lookWith(preview.look, change);
  return { look, showRing: ringSwitch(look, preview.showRing) };
}
