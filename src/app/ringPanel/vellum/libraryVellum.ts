import type { App } from 'obsidian';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { vellumWaits } from '../../tokenLooks/lookVellum';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import { ringDefaultsOf } from '../cardFrame';
import { lookWith, ringSwitch, type PanelChange } from '../ringPanelModel';
import { liveVellum } from './liveVellum';

/** A library token as a panel without a save changes it at once: the statblock's token panel. */
export interface LibraryVellumToken {
  readonly name: string;
  readonly imagePath: string;
  readonly look?: TokenLook | undefined;
  readonly showRing?: boolean | undefined;
}

/**
 * The look `change` gives a library token, with the vellum it brings made from the token's art and stored at once
 * (`liveVellum`), and the switch older versions read. A vellum that cannot be made leaves the background as it was.
 */
export async function libraryLookWithVellum(app: App, token: LibraryVellumToken, change: PanelChange): Promise<{ look: TokenLook | undefined; showRing: boolean }> {
  let look = lookWith(token.look, change);
  const showRing = ringSwitch(look, token.showRing);
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const before = resolveShownLook(token, null, defaultRing, ringOf);
  const after = resolveShownLook({ look, showRing }, null, defaultRing, ringOf);
  const artPath = after.art.picture?.kind === 'vault' ? after.art.picture.path : token.imagePath;
  const background = await liveVellum(app, { name: token.name, artPath, before, after, background: look?.background }, change, 'vault').catch((error: unknown) => {
    console.warn(`[Vellum] ${token.name} gets no vellum:`, error);
    return undefined;
  });
  if (background) look = { ...look, background };
  else if (look && vellumWaits(look.background)) {
    const { background: _waiting, ...rest } = look;
    const kept = token.look?.background;
    look = kept === undefined ? rest : { ...rest, background: kept };
    if (Object.keys(look).length === 0) look = undefined;
  }
  return { look, showRing };
}
