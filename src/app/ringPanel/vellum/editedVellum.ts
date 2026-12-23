import { TFile, type App } from 'obsidian';
import type { EditTokenInput, TokenPreview } from '../../packages/components/asset-manager/token-creator/types';
import { vellumWaits } from '../../tokenLooks/lookVellum';
import type { LookArt } from '../../tokenLooks/lookTypes';
import { storedArtExtension } from '../../services/assetImageFiles';
import { writeLookPicture } from '../../services/storedArt';
import { convertWholeArt } from '../wholeArt';
import { readArt } from './artReadings';
import { cardArtSource } from './artSources';
import { cardVellumChoice } from './cardVellum';
import type { CardVellumSave } from './savedVellum';

/**
 * Whether an edit changed what a token's stored vellum shows: its art, its crop, or its ring (the opening the vellum
 * fills). A token only opened, renamed or tagged keeps the vellum it has; nothing is written for it.
 */
export function vellumChanged(preview: TokenPreview, editToken: EditTokenInput, cropped: boolean): boolean {
  const ring = (look: TokenPreview['look']): unknown => [look?.ring, look?.over, look?.art?.scale, look?.art?.x, look?.art?.y];
  return preview.file !== null || cropped || preview.showRing !== editToken.showRing || JSON.stringify(ring(preview.look)) !== JSON.stringify(ring(editToken.look));
}

/**
 * What an edit's save makes of the token's vellum, null to keep its background as it is: vellum chosen in this edit,
 * vellum by itself where the edit put a ring on, a stored one again where the edit changed what it shows. Art on paper
 * is cut out of it for vellum chosen by hand.
 */
export async function editedVellumPlan(app: App, preview: TokenPreview, framed: boolean, changed: boolean): Promise<CardVellumSave | null> {
  const background = preview.look?.background;
  const choice = cardVellumChoice(preview, framed);
  if (!choice || (!vellumWaits(background) && background !== undefined && !changed)) return null;
  if (choice.auto) return { ...choice, cutPaper: false };
  const url = preview.storedArt && !preview.file ? preview.storedArt.url : preview.previewUrl;
  const source = url ? cardArtSource(app, preview, url) : null;
  const reading = source ? await readArt(source).catch(() => null) : null;
  return { ...choice, cutPaper: reading?.surface === 'paper' };
}

/** The stored whole art of an edited token, cut out of its paper and written as a new look picture; its art in the look then names it. */
export async function cutOutStoredArt(app: App, art: LookArt, name: string, written: string[]): Promise<LookArt> {
  const file = app.vault.getAbstractFileByPath(art.picture);
  if (!(file instanceof TFile)) return art;
  const cut = await convertWholeArt(new Blob([await app.vault.readBinary(file)]), undefined, true);
  const path = await writeLookPicture(app, name, cut.bytes, storedArtExtension(cut.bytes));
  written.push(path);
  return { ...art, picture: path };
}
