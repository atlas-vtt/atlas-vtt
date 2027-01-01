import type { App } from 'obsidian';
import type { ProcessedImage } from '../imageProcessing/imageProcessing';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { libraryLookSettled } from '../ringPanel/vellum/libraryVellum';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { bytesAt, updateConvertedToken, type TokenRecordChange } from '../services/convertedToken';
import { syncPlacedRingSwitches } from '../services/tokenRingSync';
import type { LookArt, LookHolder, TokenLook } from '../tokenLooks/lookTypes';
import { sameBytes } from '../utils/sameBytes';
import { lookWithInput } from './apiLooks';
import type { LookInput } from './apiLookTypes';
import { stillRunning, type Running } from './apiRunning';
import { apiLookWithVellum } from './apiVellum';
import type { WrittenPictures } from './apiWrittenPictures';

/** A library token as a call found it, and as it left it. */
export interface ChangedToken {
  readonly before: TokenAsset;
  readonly after: TokenAsset;
}

const wholeArtOf = (token: LookHolder): string => JSON.stringify(token.look?.art ?? null);

/**
 * The art a token had when a call came: what new art of that call replaces. Art the GM saved since is newer than what
 * the plugin asked for, and gone for good once replaced, where the plugin can call again: so it stays.
 */
export class ArtAtCall {
  private constructor(private readonly app: App, private readonly whole: string, /** The square picture's bytes; null where its file was gone. */ readonly picture: ArrayBuffer | null) {}

  static async of(app: App, token: TokenAsset): Promise<ArtAtCall> {
    // Before the first wait: the record as the call found it.
    const whole = wholeArtOf(token);
    return new ArtAtCall(app, whole, await bytesAt(app, token.imagePath));
  }

  /** Whether `token` has that art still. By its bytes, since the token editor writes a new picture over the old one's file. */
  async isOf(token: TokenAsset): Promise<boolean> {
    if (wholeArtOf(token) !== this.whole) return false;
    const now = await bytesAt(this.app, token.imagePath);
    return now === null || this.picture === null ? now === this.picture : sameBytes(new Uint8Array(now), new Uint8Array(this.picture));
  }
}

/** New art a call gives a token: its square picture, the whole of it where it brought that along, and what it replaces. */
export interface NewTokenArt {
  readonly converted: ProcessedImage;
  readonly whole: LookArt | null;
  readonly replaces: ArtAtCall;
}

/** What a call changes on a token; `look` as `LookInput` says it (null: Atlas's default, undefined: as it is). */
export interface AskedChange {
  readonly record: TokenRecordChange;
  readonly look: LookInput | null | undefined;
  readonly art: NewTokenArt | null;
}

/** `look` with `whole` in place of the whole art it had, as a new picture in Edit token takes it: its own, or none. */
function withNewArt(look: TokenLook | undefined, whole: LookArt | null): TokenLook | undefined {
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
 * Changes the library token `id` as a call asks, its vellum made anew where its new art or ring asks for it. All that
 * takes a while comes first; then art and record are stored in one step (`updateConvertedToken`), so a call that fails
 * leaves the token as it was. The GM's own changes do not wait for a call of the API: where the token changed meanwhile,
 * the change is worked out again over what it is now, without the new art where the GM gave it other art (`ArtAtCall`).
 */
export async function changeToken(app: App, running: Running, id: string, { record, look: read, art: asked }: AskedChange, vellums: WrittenPictures): Promise<ChangedToken> {
  const assets = AssetService.getInstance(app);
  const loaded = (): TokenAsset | undefined => assets.loadedTokenAssets().find((token) => token.id === id);
  /** The token as it is once no panel is writing its look any more. */
  const settled = async (): Promise<TokenAsset> => {
    await stillRunning(running, libraryLookSettled(app, id));
    const now = loaded();
    if (!now) throw new Error(`The token ${id} went while it was changed.`);
    return now;
  };
  for (;;) {
    const before = await settled();
    const art = asked && await stillRunning(running, asked.replaces.isOf(before)) ? asked : null;
    const given = givenLook({ showRing: before.showRing, look: art ? withNewArt(before.look, art.whole) : before.look }, read);
    const look = await stillRunning(running, apiLookWithVellum(app, {
      name: record.name ?? before.name, before: art?.whole ? null : { look: before.look, showRing: before.showRing !== false }, ...given,
      picture: art ? art.converted.image : before.imagePath, artChanged: art !== null,
    }, vellums, running));
    const asRead = lookNow(before);
    const isCurrent = (): boolean => { const now = loaded(); return now !== undefined && lookNow(now) === asRead; };
    await settled();
    if (isCurrent() && (!art || await stillRunning(running, art.replaces.isOf(before)))) {
      const showRing = ringSwitch(look, switchBefore(before, read));
      const change: TokenRecordChange = { ...record, ...(look !== before.look && { look }), ...((read !== undefined || look !== before.look) && { showRing }) };
      const after = await updateConvertedToken(app, assets, before, change, art && { converted: art.converted, replaces: art.replaces.picture }, isCurrent);
      if (after) {
        // Older versions read a copy of the switch on every placed token.
        if ((before.showRing !== false) !== (after.showRing !== false)) await syncPlacedRingSwitches(app, assets, [{ id, showRing: after.showRing !== false }]);
        return { before, after };
      }
    }
    await vellums.discard();
  }
}
