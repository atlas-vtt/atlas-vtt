import type { App } from 'obsidian';
import { AssetService, type TokenAsset } from '../../services/AssetService';
import { storedArtExtension } from '../../services/assetImageFiles';
import { writeLookPicture } from '../../services/storedArt';
import { setLibraryTokenLook } from '../../services/tokenRingSync';
import { trashReplacedLookPictures } from '../../services/tokenLooks/replacedLookPictures';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { isAutoVellum, takesAutoVellum, vellumOf } from '../../tokenLooks/lookVellum';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import { ringDefaultsOf } from '../cardFrame';
import { ringSwitch } from '../ringPanelModel';
import { vaultArtSource } from './artSources';
import { STORED_VELLUM, vellumPicture } from './makeVellum';
import { vellumShows } from './vellumShows';

/** The library tokens that wear `ringId`, by their own choice or the default ring, and show a vellum laid out for its opening. */
function wearing(app: App, ringId: string): TokenAsset[] {
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  return AssetService.getInstance(app).loadedTokenAssets()
    .filter((token) => {
      const background = token.look?.background;
      if (vellumOf(background) === null) return false;
      const { ring } = resolveShownLook(token, null, defaultRing, ringOf);
      return ring?.id === ringId && (!isAutoVellum(background) || takesAutoVellum(ring));
    });
}

/** `look` without its background, or with `background`. */
function withBackground(look: TokenLook | undefined, background: TokenLook['background'] | undefined): TokenLook | undefined {
  const { background: _old, ...rest } = look ?? {};
  const next = background === undefined ? rest : { ...rest, background };
  return Object.keys(next).length > 0 ? next : undefined;
}

/** The token's vellum made anew for the opening it shows now; undefined where its art leaves it nothing to show. */
async function remade(app: App, token: TokenAsset, signal: AbortSignal | undefined): Promise<TokenLook['background'] | undefined> {
  const background = token.look?.background;
  const vellum = vellumOf(background);
  if (vellum === null) return background;
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const shown = resolveShownLook(token, null, defaultRing, ringOf);
  const source = vaultArtSource(app, shown.art.picture?.kind === 'vault' ? shown.art.picture.path : token.imagePath);
  const art = await source.load();
  const auto = isAutoVellum(background);
  const order = { seed: token.name, artKey: source.key, art: () => Promise.resolve(art.still), shown, vellum, moving: art.moving };
  const painted = await vellumPicture(order, STORED_VELLUM, signal, true);
  if (!painted || !vellumShows(painted.clear, auto)) return undefined;
  const bytes = await painted.picture.arrayBuffer();
  const picture = await writeLookPicture(app, `${token.name} vellum`, bytes, storedArtExtension(bytes));
  return { picture, vellum, ...(auto && { auto: true as const }) };
}

/**
 * After an own ring's opening changed ("Adjust opening…"): the vellums of the library tokens that wear it, made anew
 * for the new opening, one token at a time behind other work in the image workers; their copies on maps follow them.
 * A token whose look changed meanwhile keeps what it has now. Gives how many it made anew.
 */
export async function remakeOpeningVellums(app: App, ringId: string, signal?: AbortSignal): Promise<number> {
  const assets = AssetService.getInstance(app);
  let count = 0;
  for (const token of wearing(app, ringId)) {
    if (signal?.aborted) break;
    try {
      const background = await remade(app, token, signal);
      const now = assets.loadedTokenAssets().find(({ id }) => id === token.id);
      if (!now || JSON.stringify(now.look ?? null) !== JSON.stringify(token.look ?? null)) {
        // Made for a look the token no longer has: the picture belongs to nothing.
        const made = background && 'picture' in background ? app.vault.getFileByPath(background.picture) : null;
        if (made) await app.fileManager.trashFile(made);
        continue;
      }
      const look = withBackground(token.look, background);
      await setLibraryTokenLook(app, token, look, ringSwitch(look, token.showRing));
      await trashReplacedLookPictures(app, assets, token, look);
      count++;
    } catch (error) {
      console.warn(`[Vellum] ${token.name} keeps the vellum of the ring's old opening:`, error);
    }
  }
  return count;
}
