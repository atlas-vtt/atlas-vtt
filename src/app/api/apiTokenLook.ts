import type { App } from 'obsidian';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { libraryLookSettled } from '../ringPanel/vellum/libraryVellum';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { setLibraryTokenLook } from '../services/tokenRingSync';
import type { LookArt, LookHolder, TokenLook } from '../tokenLooks/lookTypes';
import { lookWithInput } from './apiLooks';
import type { LookInput } from './apiLookTypes';
import { stillRunning, type Running } from './apiRunning';
import { apiLookWithVellum } from './apiVellum';
import type { WrittenPictures } from './apiWrittenPictures';

/** A library token as a call found it, and the look it left it with. */
export interface ChangedLook {
  readonly before: TokenAsset;
  readonly look: TokenLook | undefined;
}

/** New art a call gave a token, and the whole of it where it brought that along. */
export interface NewTokenArt {
  readonly whole: LookArt | null;
}

/**
 * `look` with `art` in place of the whole art of `old`, as a new picture in Edit token takes it: its own whole art, or
 * none. Whole art the GM gave the token since stays.
 */
function withNewArt(old: TokenLook | undefined, look: TokenLook | undefined, { whole }: NewTokenArt): TokenLook | undefined {
  if (look?.art?.picture !== old?.art?.picture) return look;
  if (whole) return { ...look, art: whole };
  if (!look?.art) return look;
  const { art: _replaced, ...rest } = look;
  return Object.keys(rest).length > 0 ? rest : undefined;
}

/** The look and ring switch a token has once the ring and colour `read` gives are laid over its own. */
export function givenLook(token: LookHolder, read: LookInput | null | undefined): { readonly look: TokenLook | undefined; readonly showRing: boolean } {
  if (read === undefined) return { look: token.look, showRing: token.showRing !== false };
  const look = lookWithInput(token.look, read);
  return { look, showRing: ringSwitch(look, switchBefore(token, read)) };
}

/** A token that goes back to Atlas's default ring wears it, whatever its switch said for the ring it had. */
const switchBefore = (token: LookHolder, read: LookInput | null | undefined): boolean | undefined => (read === null ? true : token.showRing);

const lookNow = (token: TokenAsset): string => JSON.stringify([token.look ?? null, token.showRing !== false, token.imagePath]);

/**
 * Stores the ring and colour `read` gives (null: Atlas's default, undefined: as they are) on `token`, with its vellum
 * made anew where they or its new art (`art`, null for none), which takes the place of the whole art its look kept, ask
 * for it. The GM's own changes do not wait for a call of the API, so where the token's look changed while the vellum was
 * painted, that vellum is dropped and `read` laid over the look it has now.
 */
export async function changeTokenLook(app: App, running: Running, token: TokenAsset, read: LookInput | null | undefined, art: NewTokenArt | null, vellums: WrittenPictures): Promise<ChangedLook> {
  const assets = AssetService.getInstance(app);
  /** The token as it is once no panel is writing its look any more. */
  const settled = async (): Promise<TokenAsset> => {
    await stillRunning(running, libraryLookSettled(app, token.id));
    const now = assets.loadedTokenAssets().find(({ id }) => id === token.id);
    if (!now) throw new Error(`The token ${token.id} went while it was changed.`);
    return now;
  };
  for (let before = await settled(); ;) {
    const own = { look: before.look, showRing: before.showRing !== false };
    const given = givenLook({ ...before, look: art ? withNewArt(token.look, before.look, art) : before.look }, read);
    const look = await stillRunning(running, apiLookWithVellum(app, { name: before.name, before: art?.whole ? null : own, ...given, picture: before.imagePath, artChanged: art !== null }, vellums, running));
    const now = await settled();
    if (lookNow(now) === lookNow(before)) {
      // Through the ring sync, which keeps the switch older versions read true on the token and its placed copies.
      if (read !== undefined || look !== before.look) await setLibraryTokenLook(app, before, look, ringSwitch(look, switchBefore(before, read)));
      return { before, look };
    }
    await vellums.discard();
    before = now;
  }
}
