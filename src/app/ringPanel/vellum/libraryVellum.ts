import type { App } from 'obsidian';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { vellumWaits } from '../../tokenLooks/lookVellum';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import { ringDefaultsOf } from '../cardFrame';
import { lookWith, ringSwitch, type PanelChange } from '../ringPanelModel';
import { liveVellum, vellumAsked } from './liveVellum';

/** A library token as a panel without a save changes it at once: the statblock's token panel. */
export interface LibraryVellumToken {
  readonly name: string;
  readonly imagePath: string;
  readonly look?: TokenLook | undefined;
  readonly showRing?: boolean | undefined;
}

/** A library token's look and the switch older versions read, as one write stores them. */
export interface LibraryLookWrite {
  readonly look: TokenLook | undefined;
  readonly showRing: boolean;
}

/**
 * What `change` writes on a library token: at once (`now`), and where it brings vellum, a second write once that is
 * made from the token's art and stored (`later`; null where none can be). A chosen vellum waits for its picture, so
 * `now` keeps the background the token had; a ring shows at once and its vellum follows.
 */
export function libraryLookChange(app: App, token: LibraryVellumToken, change: PanelChange): { now: LibraryLookWrite; later: Promise<LibraryLookWrite | null> | null } {
  const look = lookWith(token.look, change);
  const showRing = ringSwitch(look, token.showRing);
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const before = resolveShownLook(token, null, defaultRing, ringOf);
  const after = resolveShownLook({ look, showRing }, null, defaultRing, ringOf);
  const vellumToken = { name: token.name, artPath: after.art.picture?.kind === 'vault' ? after.art.picture.path : token.imagePath, before, after, background: look?.background };
  const kept = withBackgroundOf(look, token.look);
  if (!vellumAsked(vellumToken, change)) return { now: { look: kept, showRing }, later: null };
  const later = liveVellum(app, vellumToken, change, 'vault').then(
    (background) => (background ? { look: { ...look, background }, showRing } : null),
    (error: unknown) => {
      console.warn(`[Vellum] ${token.name} gets no vellum:`, error);
      return null;
    },
  );
  return { now: { look: kept, showRing }, later };
}

/** `look` with a background still to be made back to the one `before` had: a look never keeps one. */
function withBackgroundOf(look: TokenLook | undefined, before: TokenLook | undefined): TokenLook | undefined {
  if (!look || !vellumWaits(look.background)) return look;
  const { background: _waiting, ...rest } = look;
  const kept = before?.background;
  const next = kept === undefined ? rest : { ...rest, background: kept };
  return Object.keys(next).length > 0 ? next : undefined;
}
