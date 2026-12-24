import type { App } from 'obsidian';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { setLibraryTokenLook } from '../services/tokenRingSync';
import type { TokenLook } from '../tokenLooks/lookTypes';
import { lookWithInput } from './apiLooks';
import type { LookInput } from './apiLookTypes';
import { stillRunning, type Running } from './apiRunning';
import { apiLookWithVellum, type WrittenVellums } from './apiVellum';

/** A library token as a call found it, and the look it left it with. */
export interface ChangedLook {
  readonly before: TokenAsset;
  readonly look: TokenLook | undefined;
}

const lookNow = (token: TokenAsset): string => JSON.stringify([token.look ?? null, token.showRing !== false, token.imagePath]);

/**
 * Stores the ring and colour `read` gives (null: Atlas's default, undefined: as they are) on `token`, with its vellum
 * made anew where they or its new art ask for it. The GM's own changes do not wait for a call of the API, so where the
 * token's look changed while the vellum was painted, that vellum is dropped and `read` laid over the look it has now.
 */
export async function changeTokenLook(app: App, running: Running, token: TokenAsset, read: LookInput | null | undefined, artChanged: boolean, vellums: WrittenVellums): Promise<ChangedLook> {
  const assets = AssetService.getInstance(app);
  for (let before = token; ;) {
    const own = { look: before.look, showRing: before.showRing !== false };
    const given = read === undefined ? before.look : lookWithInput(before.look, read);
    // A token that goes back to Atlas's default ring wears it, whatever its switch said for the ring it had.
    const switched = read === null ? true : before.showRing;
    const showRing = read === undefined ? own.showRing : ringSwitch(given, switched);
    const look = await stillRunning(running, apiLookWithVellum(app, { name: before.name, before: own, look: given, showRing, picture: before.imagePath, artChanged }, vellums, running));
    const now = assets.loadedTokenAssets().find(({ id }) => id === token.id);
    if (!now) throw new Error(`The token ${token.id} went while it was changed.`);
    if (lookNow(now) === lookNow(before)) {
      // Through the ring sync, which keeps the switch older versions read true on the token and its placed copies.
      if (read !== undefined || look !== before.look) await setLibraryTokenLook(app, before, look, ringSwitch(look, switched));
      return { before, look };
    }
    await vellums.discard();
    before = now;
  }
}
