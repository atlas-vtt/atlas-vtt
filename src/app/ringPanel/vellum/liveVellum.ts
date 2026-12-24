import type { App } from 'obsidian';
import { isAutoVellum, vellumOf, vellumToMake, vellumWaits } from '../../tokenLooks/lookVellum';
import type { LookBackground, TokenLook, Vellum } from '../../tokenLooks/lookTypes';
import type { ShownLook, ShownRing } from '../../tokenLooks/shownLook';
import type { ArtSource, ArtStill } from './artReadings';
import { vaultArtSource } from './artSources';
import type { VellumAsk } from './vellumJob';

/** A token whose look a host changes: on a map, in a statblock's panel, in Edit token on a map, through a plugin. */
export interface LiveVellumToken {
  /** Names the vellum's file and seeds its skin: the token's name, so its duplicates share one. */
  readonly name: string;
  /** The art the token shows after the change: its whole art, or its picture. */
  readonly artPath: string;
  /** What it shows before the change and after it. */
  readonly before: ShownLook;
  readonly after: ShownLook;
  /** What its look, over what it follows, says of its background after the change: `undefined` is nothing chosen. */
  readonly background: LookBackground | null | undefined;
  /** The change gave it new art (a new picture where the look keeps no whole art of its own). */
  readonly artChanged?: boolean;
}

/** The box a ring gives vellum: built-in rings all fill the token's own disc. */
const boxOf = (ring: ShownRing | null): unknown => (ring === null ? null : ring.builtIn ? 'built-in' : [ring.opening, ring.span, ring.aspect, ring.shape]);

/** What of a shown look a vellum is painted for: the box its ring gives it and where the art lies in it. */
const frameOf = (shown: ShownLook): string => JSON.stringify([boxOf(shown.ring), shown.art]);

/**
 * The vellum `token` asks for: one still to be made (chosen, or come by itself where it is automatic and a ring shows),
 * one come by itself with a ring put on (where `byItself`: in a panel, and for a token a plugin makes), or the one it
 * has, again for new art or another opening, as automatic as it was.
 */
export function vellumAsked(token: LiveVellumToken, byItself = true): { vellum: Vellum; auto: boolean } | null {
  const { before, after, background } = token;
  const vellum = vellumOf(background);
  const auto = isAutoVellum(background);
  if (vellum !== null && vellumWaits(background)) return auto && after.ring === null ? null : { vellum, auto };
  if (after.ring === null) return null;
  if (byItself && before.ring === null && background === undefined) return { vellum: true, auto: true };
  if (vellum !== null && (token.artChanged === true || frameOf(before) !== frameOf(after))) return { vellum, auto };
  return null;
}

/**
 * The background `token` asks for after a choice, as a host that shows it at once keeps it: a vellum the choice brings
 * as one still to be made (`vellumToMake`), so a newer choice tells what it changes of it; else the one it has.
 */
export function askedBackground(token: LiveVellumToken): LookBackground | null | undefined {
  const asked = vellumAsked(token);
  return asked ? vellumToMake(asked.vellum, asked.auto) : token.background;
}

/** `asked` as it shows while its vellum is made: a background still to be made shows the one `shown` has. */
export function shownWhileMade<T extends { readonly look?: TokenLook | undefined }>(asked: T, shown: { readonly look?: TokenLook | undefined }): T {
  const look = asked.look;
  if (!look || !vellumWaits(look.background)) return asked;
  const { background: _waiting, ...rest } = look;
  const kept = shown.look?.background;
  const next: TokenLook = kept === undefined ? rest : { ...rest, background: kept };
  return { ...asked, look: Object.keys(next).length > 0 ? next : undefined };
}

/**
 * What a vellum made for `token` is a picture of: its art, its frame and its background. A host that shows the change
 * at once takes the vellum only while this is what the token is now; a new colour or Over the top keeps it.
 */
export const vellumInputs = (app: App, token: Pick<LiveVellumToken, 'artPath' | 'after' | 'background'>): string =>
  JSON.stringify([vaultArtSource(app, token.artPath).key, frameOf(token.after), token.background === undefined ? 'nothing chosen' : token.background]);

/** Loads each art once for a change made on many tokens at once. */
export type ArtLoads = Map<string, Promise<ArtStill>>;

/** Art of the vault, loaded once per `loads`. */
function loadedOnce(source: ArtSource, loads: ArtLoads): ArtSource {
  return {
    key: source.key,
    load: () => {
      let load = loads.get(source.key);
      if (!load) loads.set(source.key, load = source.load());
      return load;
    },
  };
}

/** The vellum `asked` of `token` as a host makes it, from its art in the vault. */
export function liveAsk(app: App, token: LiveVellumToken, asked: { vellum: Vellum; auto: boolean }, loads: ArtLoads = new Map()): VellumAsk {
  return { seed: token.name, art: loadedOnce(vaultArtSource(app, token.artPath), loads), shown: token.after, ...asked };
}

/** One key per vellum: tokens whose vellum would be the same picture share it. */
export const askKey = (ask: VellumAsk): string => JSON.stringify([ask.seed, ask.art.key, frameOf(ask.shown), ask.vellum, ask.auto]);
