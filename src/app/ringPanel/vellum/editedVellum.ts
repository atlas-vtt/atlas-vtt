import type { App } from 'obsidian';
import type { EditTokenInput, TokenPreview } from '../../packages/components/asset-manager/token-creator/types';
import { isAutoVellum, takesAutoVellum, vellumWaits } from '../../tokenLooks/lookVellum';
import { readArt } from './artReadings';
import { cardRing, ringDefaultsOf, type RingDefaults } from '../cardFrame';
import { cardSource } from '../cardShown';
import { cardVellumChoice } from './cardVellum';
import { vellumBoxOf } from './liveVellum';
import type { CardVellumSave } from './savedVellum';

/**
 * Whether an edit changed what a token's stored vellum shows: its art, its crop, or the opening its ring gives the
 * vellum. Built-in rings share the token's disc (`vellumBoxOf`), so switching among them keeps the vellum as it is.
 */
export function vellumChanged(preview: TokenPreview, editToken: EditTokenInput, cropped: boolean, defaults: RingDefaults): boolean {
  const art = (look: TokenPreview['look']): unknown => [look?.art?.scale, look?.art?.x, look?.art?.y];
  if (preview.file !== null || cropped || JSON.stringify(art(preview.look)) !== JSON.stringify(art(editToken.look))) return true;
  const beforeRing = cardRing(editToken, defaults);
  const afterRing = cardRing(preview, defaults);
  // One the ring before hid (a ring with its own background) may have been made for other art than the token has now.
  if (isAutoVellum(preview.look?.background) && !takesAutoVellum(beforeRing)) return true;
  return JSON.stringify(vellumBoxOf(beforeRing)) !== JSON.stringify(vellumBoxOf(afterRing));
}

/**
 * What an edit's save makes of the token's vellum, null to keep its background as it is: vellum chosen in this edit,
 * vellum by itself where the edit put a ring on, a stored one again where the edit changed what it shows. Art on paper
 * is cut out of it for vellum chosen by hand.
 */
export async function editedVellumPlan(app: App, preview: TokenPreview, framed: boolean, changed: boolean): Promise<CardVellumSave | null> {
  const background = preview.look?.background;
  const defaults = ringDefaultsOf(app);
  const choice = cardVellumChoice(preview, framed ? cardRing(preview, defaults) : null);
  if (!choice || (!vellumWaits(background) && background !== undefined && !changed)) return null;
  if (choice.auto) return { ...choice, cutPaper: false };
  const source = cardSource(app, preview, defaults);
  const reading = source ? await readArt(source).catch(() => null) : null;
  return { ...choice, cutPaper: reading?.surface === 'paper' };
}
