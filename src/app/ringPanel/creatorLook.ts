import type { TokenPreview, TokenPreviewPatch } from '../packages/components/asset-manager/token-creator/types';
import { lookWith, panelValueOf, ringSwitch, type PanelChange, type PanelValue } from './ringPanelModel';

/** What the panel shows of a card. */
export const previewPanelValue = (preview: Pick<TokenPreview, 'look' | 'showRing'>): PanelValue => panelValueOf(preview.look, preview.showRing);

/** A card changed by the panel: its look, and the ring switch older versions read, kept true to it. */
export function previewLookPatch(preview: Pick<TokenPreview, 'look' | 'showRing'>, change: PanelChange): TokenPreviewPatch {
  const look = lookWith(preview.look, change);
  return { look, showRing: ringSwitch(look, preview.showRing) };
}
