import type { App } from 'obsidian';
import { imageDimensions } from '../../imageProcessing/imageDimensions';
import { renderVellumImage } from '../../imageProcessing/imageProcessing';
import { storedArtExtension } from '../../services/assetImageFiles';
import { writeLookPicture } from '../../services/storedArt';
import { CLEAR_FOR_AUTO_VELLUM, vellumHue, vellumTint } from '../../tokenLooks/lookVellum';
import { TINT } from '../../imageProcessing/vellum';
import type { LookBackground, Vellum } from '../../tokenLooks/lookTypes';
import type { ShownLook } from '../../tokenLooks/shownLook';
import { frameKey, vellumFrame } from './vellumFrame';

/** One token's vellum to paint: the art as the token shows it and where, and in what colour. */
export interface VellumOrder {
  /** Seeds the vellum's skin: the token's name, so its quick vellum and its stored one are the same piece of skin. */
  readonly seed: string;
  /** Names the art: tokens whose art, place and colour are the same share one picture. */
  readonly artKey: string;
  /** The art the token shows, cut out of its paper already where it is to be. */
  readonly art: () => Promise<Blob>;
  /** The token's look as drawn, its art where it lies; its background does not count. */
  readonly shown: ShownLook;
  readonly vellum: Vellum;
  /** Art that moves casts no shadow: one painted into a still picture would stand where the art no longer is. */
  readonly moving: boolean;
}

/** The quick vellum a panel or card shows at once; the stored one is made at the size the token needs. */
export const QUICK_VELLUM = { minSize: 32, maxSize: 192, quality: 0.85 } as const;
/** A stored vellum: as many pixels as the art has across it, never more than a token's whole art. */
export const STORED_VELLUM = { minSize: 64, maxSize: 1024, quality: 0.92 } as const;

type Size = typeof QUICK_VELLUM | typeof STORED_VELLUM;

/** A painted vellum, and the share of its inner disc the art leaves clear as it lies. */
export interface PaintedVellum {
  readonly picture: Blob;
  readonly clear: number;
}

/** The vellum of `order` as a picture, or null where the token shows no art to lie behind. */
export async function vellumPicture(order: VellumOrder, size: Size, signal?: AbortSignal): Promise<PaintedVellum | null> {
  const art = await order.art();
  const dimensions = await imageDimensions(art);
  const frame = vellumFrame(order.shown, dimensions ?? { width: 1, height: 1 });
  if (!frame) return null;
  const hue = order.vellum === true ? undefined : vellumHue(order.vellum);
  const tint = order.vellum === true ? undefined : vellumTint(order.vellum) * TINT;
  const { image, clear } = await renderVellumImage(art, {
    placement: frame.placement, aspect: frame.aspect, minSize: size.minSize, maxSize: size.maxSize,
    vellum: { kind: 'vellum', seed: order.seed, ...(hue !== undefined && { hue }), ...(tint !== undefined && { tint }), ...(order.moving && { shadow: false }) },
  }, size.quality, { ...(signal && { signal }), background: size === QUICK_VELLUM });
  return { picture: image, clear: clear ?? 0 };
}

/** Whether a vellum whose art leaves `clear` of it shows: one that came by itself needs `CLEAR_FOR_AUTO_VELLUM`, a chosen one anything. */
export const vellumShows = (clear: number, auto: boolean): boolean => clear >= (auto ? CLEAR_FOR_AUTO_VELLUM : CLEAR_FOR_CHOSEN);

/** What of a chosen vellum must show: under less, the art covers all of it, a picture nothing would ever see. */
const CLEAR_FOR_CHOSEN = 0.005;

/** What makes two orders the same picture; null where the token shows no art to lie behind. */
async function orderKey(order: VellumOrder, art: Blob, auto: boolean): Promise<string | null> {
  const dimensions = await imageDimensions(art);
  const frame = vellumFrame(order.shown, dimensions ?? { width: 1, height: 1 });
  return frame && JSON.stringify([order.seed, order.artKey, frameKey(frame), order.vellum, order.moving, auto]);
}

/** Writes a vellum's bytes as a look's picture and gives its vault path: Atlas's assets folder, or a save's own batch. */
export type VellumWriter = (name: string, bytes: ArrayBuffer) => Promise<string>;

/** Stored vellums by what they are a picture of, so duplicates of a token and the same choice made again share one file. */
const stored = new WeakMap<App, Map<string, Promise<LookBackground | null>>>();

async function written(order: VellumOrder, auto: boolean, write: VellumWriter): Promise<LookBackground | null> {
  const painted = await vellumPicture(order, STORED_VELLUM);
  if (!painted || !vellumShows(painted.clear, auto)) return null;
  const bytes = await painted.picture.arrayBuffer();
  const picture = await write(`${order.seed} vellum`, bytes);
  return { picture, vellum: order.vellum, ...(auto && { auto: true as const }) };
}

/**
 * The background a token stores for the vellum of `order`: a picture written as a look's picture Atlas made
 * (`writeLookPicture`), at the size the token needs; null where it would not show (`vellumShows`). Without a writer of
 * its own (a save that takes back what it wrote), one made before for the same art, place and colour is used again
 * while its file is there, so duplicates of a token share one.
 */
export async function storeVellum(app: App, order: VellumOrder, options: { auto: boolean; write?: VellumWriter }): Promise<LookBackground | null> {
  const art = await order.art();
  const fixed: VellumOrder = { ...order, art: () => Promise.resolve(art) };
  if (options.write) return written(fixed, options.auto, options.write);
  const key = await orderKey(order, art, options.auto);
  if (key === null) return null;
  let made = stored.get(app);
  if (!made) stored.set(app, made = new Map<string, Promise<LookBackground | null>>());
  const before = made.get(key);
  if (before) {
    const background = await before.catch(() => null);
    if (background && 'picture' in background && app.vault.getAbstractFileByPath(background.picture)) return background;
  }
  const writing = written(fixed, options.auto, (name, bytes) => writeLookPicture(app, name, bytes, storedArtExtension(bytes)));
  made.set(key, writing);
  writing.catch(() => { if (made.get(key) === writing) made.delete(key); });
  return writing;
}
