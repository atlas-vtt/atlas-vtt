import { TFile, type App } from 'obsidian';
import { vellumOf, vellumWaits } from '../tokenLooks/lookVellum';
import type { TokenLook } from '../tokenLooks/lookTypes';
import { resolveShownLook } from '../tokenLooks/resolveLook';
import { ringDefaultsOf } from '../ringPanel/cardFrame';
import { withSavedVellum } from '../ringPanel/vellum/savedVellum';
import type { CardVellumChoice } from '../ringPanel/vellum/cardVellum';

/** A library token a plugin makes or changes, as its vellum is made for it. */
export interface ApiVellumToken {
  readonly name: string;
  readonly look: TokenLook | undefined;
  readonly showRing: boolean;
  /** The token's cropped picture, where its look keeps no whole art. */
  readonly picture: Blob | string;
}

async function artOf(app: App, token: ApiVellumToken): Promise<Blob> {
  const path = token.look?.art?.picture ?? (typeof token.picture === 'string' ? token.picture : null);
  if (path === null) return token.picture as Blob;
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) throw new Error(`${path} is not in the vault.`);
  return new Blob([await app.vault.readBinary(file)]);
}

/**
 * The look a plugin's call stores for `token`, with the vellum it asked for made from the token's art and stored as a
 * picture, and, where `byItself` (`libraryTokens.create` given no background), the vellum that comes by itself with a
 * ring on see-through art. Never a vellum still to be made.
 */
export async function apiLookWithVellum(app: App, token: ApiVellumToken, byItself: boolean): Promise<TokenLook | undefined> {
  const background = token.look?.background;
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const wearsRing = resolveShownLook({ look: token.look, showRing: token.showRing }, null, defaultRing, ringOf).ring !== null;
  const plan: CardVellumChoice | null = vellumWaits(background)
    ? { vellum: vellumOf(background)!, auto: false }
    : byItself && background === undefined && wearsRing ? { vellum: true, auto: true } : null;
  const still = plan ? await artOf(app, token).catch(() => null) : null;
  return withSavedVellum(app, { look: token.look, showRing: token.showRing, name: token.name, art: { still: still ?? new Blob(), moving: false } }, still ? plan : null);
}
