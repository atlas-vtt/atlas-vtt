import type { App } from 'obsidian';
import { artSrc } from '../services/artStills';
import type { ShownLook } from '../tokenLooks/shownLook';
import type { TokenEntity } from '../types';
import { normalizeImagePath } from '../utils/pathUtils';
import { vaultArtSource } from './vellum/artSources';
import type { VellumArtToken } from './vellum/vellumArt';

/** An address the art names itself by, which no file of the vault stands behind. */
const ADDRESS = /^(https?|data|blob):/i;

/**
 * Where a token's art loads from: its whole art where its look keeps one, else its picture, as the map finds it
 * (`normalizeImagePath`), a moving one by its still.
 */
export function tokenArtUrl(app: App, token: Pick<TokenEntity, 'imagePath'>, whole: string | null): string | null {
  const path = whole ?? token.imagePath;
  if (ADDRESS.test(path)) return path;
  const file = app.vault.getFileByPath(normalizeImagePath(path));
  return file ? artSrc(app, file) : null;
}

/** The art a placed token shows: its whole art where its look keeps one, else its picture. */
const shownArtPath = (shown: ShownLook, token: Pick<TokenEntity, 'imagePath'>): string =>
  (shown.art.picture?.kind === 'vault' ? shown.art.picture.path : token.imagePath);

/** A placed token's art as vellum reads it, in the look it shows. */
export const vellumArtOf = (app: App, token: Pick<TokenEntity, 'imagePath'>, shown: ShownLook): VellumArtToken =>
  ({ source: vaultArtSource(app, shownArtPath(shown, token)), shown: () => shown });
