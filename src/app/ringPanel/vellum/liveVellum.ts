import type { App } from 'obsidian';
import { isAutoVellum, vellumOf } from '../../tokenLooks/lookVellum';
import type { LookBackground, Vellum } from '../../tokenLooks/lookTypes';
import type { ShownLook, ShownRing } from '../../tokenLooks/shownLook';
import { holdPicture } from '../heldPictures';
import type { PanelChange } from '../ringPanelModel';
import type { ArtStill } from './artReadings';
import { vaultArtSource } from './artSources';
import { STORED_VELLUM, storeVellum, vellumPicture, vellumShows, type VellumOrder } from './makeVellum';

/** A token whose look a panel changes where its art cannot change: on a map, in a statblock's panel, in Edit token on a map. */
export interface LiveVellumToken {
  /** Names the vellum's file and seeds its skin: the token's name, so its duplicates share one. */
  readonly name: string;
  /** The art the token shows: its whole art, or its picture. */
  readonly artPath: string;
  /** What it shows before the change and after it. */
  readonly before: ShownLook;
  readonly after: ShownLook;
  /** What its look, over what it follows, says of its background after the change: `undefined` is nothing chosen. */
  readonly background: LookBackground | null | undefined;
}

/** Whether two rings give vellum the same box: built-in rings all fill the token's own disc. */
function sameBox(a: ShownRing | null, b: ShownRing | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.builtIn && b.builtIn) return true;
  return JSON.stringify([a.opening, a.span, a.aspect, a.shape, a.builtIn]) === JSON.stringify([b.opening, b.span, b.aspect, b.shape, b.builtIn]);
}

/** The vellum a change asks of `token`: chosen, come by itself with a ring put on, or the one it has, again for another opening. */
export function vellumAsked(token: Pick<LiveVellumToken, 'before' | 'after' | 'background'>, change: PanelChange): { vellum: Vellum; auto: boolean } | null {
  if ('vellum' in change) return { vellum: change.vellum, auto: false };
  if (!('ring' in change) || token.after.ring === null) return null;
  const vellum = vellumOf(token.background);
  if (token.before.ring === null && token.background === undefined) return { vellum: true, auto: true };
  if (vellum !== null && !sameBox(token.before.ring, token.after.ring)) return { vellum, auto: isAutoVellum(token.background) };
  return null;
}

/** Loads each art once for a change made on many tokens at once. */
export type ArtLoads = Map<string, Promise<ArtStill>>;

function orderOf(app: App, token: LiveVellumToken, vellum: Vellum, loads: ArtLoads): VellumOrder {
  const source = vaultArtSource(app, token.artPath);
  let load = loads.get(source.key);
  if (!load) loads.set(source.key, load = source.load());
  const art = load;
  return { seed: token.name, artKey: source.key, art: async () => (await art).still, shown: token.after, vellum, moving: false };
}

/**
 * The background the change brings `token` with its vellum, made now from its art as it is (never cut out: its art
 * cannot change here), at the size it needs; undefined where it brings none or its art leaves it nothing to show.
 * Stored at once (`vault`, shared by duplicates), or held until a dialog saves (`hold`).
 */
export async function liveVellum(app: App, token: LiveVellumToken, change: PanelChange, keep: 'vault' | 'hold', loads: ArtLoads = new Map()): Promise<LookBackground | undefined> {
  const asked = vellumAsked(token, change);
  if (!asked) return undefined;
  const order = orderOf(app, token, asked.vellum, loads);
  const source = loads.get(vaultArtSource(app, token.artPath).key);
  const moving = source ? (await source).moving : false;
  const moved: VellumOrder = { ...order, moving };
  if (keep === 'vault') return await storeVellum(app, moved, { auto: asked.auto }) ?? undefined;
  const painted = await vellumPicture(moved, STORED_VELLUM);
  if (!painted || !vellumShows(painted.clear, asked.auto)) return undefined;
  const picture = holdPicture(new File([painted.picture], `${token.name} vellum.webp`, { type: painted.picture.type }));
  return { picture, vellum: asked.vellum, ...(asked.auto && { auto: true as const }) };
}
