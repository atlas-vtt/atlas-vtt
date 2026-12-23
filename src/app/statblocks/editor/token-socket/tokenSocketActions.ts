/**
 * What the token socket's panel does to the note and its links. Links go
 * through `TokenStatblockLinkService`, as the asset manager's do: a statblock
 * may be linked by many tokens, each token links one statblock. It writes
 * the note's `image` through `NoteFieldWriter` and updates the tokens on
 * every map. Art chosen without a token is written through the pane, as any
 * value it edits.
 */

import { TFile, type App } from 'obsidian';
import { AssetService, type TokenAsset } from '../../../services/AssetService';
import { TokenStatblockLinkService } from '../../../services/TokenStatblockLinkService';
import { setLibraryTokenLook } from '../../../services/tokenRingSync';
import { trashReplacedLookPictures } from '../../../services/tokenLooks/replacedLookPictures';
import type { PanelChange } from '../../../ringPanel/ringPanelModel';
import { libraryLookChange } from '../../../ringPanel/vellum/libraryVellum';
import { linkedTokenArt, statblockImageFile, statblockImageSrc, statblockImageToken } from '../../render/shared/statblockImage';
import type { TemplateField } from '../../model/templateTypes';
import { valueText } from '../../values/valueText';
import type { PaneEditController } from '../statblock-pane/paneEditContext';
import { fieldPatches } from '../statblock-pane/valuePatches';
import type { CardToken } from './useNoteTokens';
import { isVaultImage } from '../../../utils/vaultImage';
import { artSrc as shownArtSrc } from '../../../services/artStills';
import { t } from '../../../i18n';

/** The key Fantasy Statblocks reads the art from, which the link service writes. */
const LINK_IMAGE_KEY = 'image';

/** The address the art of `field` shows from now; '' when the note names none, or none the vault holds. */
export function artSrc(pane: PaneEditController, field: TemplateField): string {
  return statblockImageSrc(pane.app, valueText(pane.read(field).value), pane.notePath);
}

/** Whether the note's art is the token's own: the token marked as the statblock's image. */
export function isTheArt(app: App, token: CardToken, art: string): boolean {
  if (!art || !token.imagePath) return false;
  const file = app.vault.getAbstractFileByPath(token.imagePath);
  return file instanceof TFile && shownArtSrc(app, file) === art;
}

/** The vault image the note's art names, which a token can be made from; null for none or a web address. */
export function artFile(pane: PaneEditController, field: TemplateField): TFile | null {
  const file = statblockImageFile(pane.app, valueText(pane.read(field).value), pane.notePath);
  return file && isVaultImage(file) ? file : null;
}

/** The token whose art the note's art is, whose ring the panel's ring button sets; null for art of no token. */
export function artToken(pane: PaneEditController, field: TemplateField): TokenAsset | null {
  return statblockImageToken(pane.app, valueText(pane.read(field).value), pane.notePath);
}

/** What the socket shows: the note's art, else (none, or a file the vault no longer holds) its first linked token's. */
export interface ShownArt {
  /** '' for nothing to show. */
  src: string;
  /** The token the art is, whose ring the panel's ring button sets; null for art of no token. */
  token: TokenAsset | null;
}

export function shownArt(pane: PaneEditController, field: TemplateField): ShownArt {
  const own = artSrc(pane, field);
  if (own) return { src: own, token: artToken(pane, field) };
  const linked = linkedTokenArt(pane.app, pane.notePath);
  return linked ?? { src: '', token: null };
}

/**
 * Changes the token's look as the ring panel asks, which every copy on a map that follows it shows; a ring put on or
 * taken off is said. A picture Atlas wrote for the look that it lets go goes to the trash where nothing shows it.
 */
export async function setLook(pane: PaneEditController, token: TokenAsset, change: PanelChange): Promise<void> {
  const { now, later } = libraryLookChange(pane.app, token, change);
  const assets = AssetService.getInstance(pane.app);
  if (!('vellum' in change)) {
    await setLibraryTokenLook(pane.app, token, now.look, now.showRing);
    await trashReplacedLookPictures(pane.app, assets, token, now.look);
    if ('ring' in change) pane.announce(change.ring !== null ? t('statblockEditor.token.hasRing', { name: token.name }) : t('statblockEditor.token.noRing', { name: token.name }));
  }
  const made = await later;
  if (!made) return;
  // Only over the look it was made for: a choice made meanwhile is newer.
  const current = assets.loadedTokenAssets().find(({ id }) => id === token.id);
  const base = 'vellum' in change ? token.look : now.look;
  if (!current || JSON.stringify(current.look ?? null) !== JSON.stringify(base ?? null)) return;
  await setLibraryTokenLook(pane.app, current, made.look, made.showRing);
  await trashReplacedLookPictures(pane.app, assets, current, made.look);
}

/** Writes `path` as the note's art: one step of the note's history, as any value the pane edits. */
export async function setArt(pane: PaneEditController, field: TemplateField, path: string): Promise<void> {
  const read = pane.read(field);
  await pane.write(field, fieldPatches(field.key, read, path), { base: read.value, mine: path });
}

/**
 * Links the token to the note, beside any token linked already. Its art
 * becomes the note's picture only where the note has none that shows (the
 * link service writes `image`; a template that keeps its art under another
 * key gets it there); a picture that shows stays, and "Use its art" swaps it.
 * The panel shows the link, so the service announces only a token it moved
 * from another statblock.
 */
export async function linkToken(pane: PaneEditController, notePath: string, field: TemplateField, token: CardToken): Promise<boolean> {
  if (!token.imagePath) return false;
  const hadArt = artSrc(pane, field) !== '';
  const linked = await TokenStatblockLinkService.getInstance(pane.app).linkTokenToStatblock(token.imagePath, notePath, {
    updateStatblockAvatar: true,
    notice: false,
  });
  if (linked && !hadArt && field.key !== LINK_IMAGE_KEY) await setArt(pane, field, token.imagePath);
  return linked;
}

/** Unlinks the token; the note's `image` goes with it where it was the token's art. */
export async function unlinkToken(app: App, token: CardToken): Promise<boolean> {
  if (!token.imagePath) return false;
  return TokenStatblockLinkService.getInstance(app).unlinkToken(token.imagePath, { updateStatblockAvatar: true });
}

/** Makes a token of the note's art in the pane's collection and links it, as "Create token from statblock image" does. */
export async function makeToken(app: App, notePath: string, collectionId: string): Promise<boolean> {
  const made = await TokenStatblockLinkService.getInstance(app).createTokenFromStatblockImage(notePath, collectionId);
  return made !== null;
}
