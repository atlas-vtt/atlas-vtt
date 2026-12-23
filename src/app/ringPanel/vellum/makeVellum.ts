import type { App } from 'obsidian';
import { imageDimensions } from '../../imageProcessing/imageDimensions';
import { renderVellumImage } from '../../imageProcessing/imageProcessing';
import { storedArtExtension } from '../../services/assetImageFiles';
import { writeLookPicture } from '../../services/storedArt';
import { vellumHue } from '../../tokenLooks/lookVellum';
import type { Vellum } from '../../tokenLooks/lookTypes';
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
export const STORED_VELLUM = { minSize: 64, maxSize: 1024, quality: 0.85 } as const;

type Size = typeof QUICK_VELLUM | typeof STORED_VELLUM;

/** The vellum of `order` as a picture, or null where the token shows no art to lie behind. */
export async function vellumPicture(order: VellumOrder, size: Size, signal?: AbortSignal): Promise<Blob | null> {
  const art = await order.art();
  const dimensions = await imageDimensions(art);
  const frame = vellumFrame(order.shown, dimensions ?? { width: 1, height: 1 });
  if (!frame) return null;
  const hue = order.vellum === true ? undefined : vellumHue(order.vellum);
  const { image } = await renderVellumImage(art, {
    placement: frame.placement, aspect: frame.aspect, minSize: size.minSize, maxSize: size.maxSize,
    vellum: { kind: 'vellum', seed: order.seed, ...(hue !== undefined && { hue }), ...(order.moving && { shadow: false }) },
  }, size.quality, { ...(signal && { signal }), background: size === QUICK_VELLUM });
  return image;
}

/** What makes two orders the same picture. Undefined where the art's size is not known yet. */
export async function orderKey(order: VellumOrder, art: Blob): Promise<string | null> {
  const dimensions = await imageDimensions(art);
  const frame = vellumFrame(order.shown, dimensions ?? { width: 1, height: 1 });
  return frame && `${order.seed}|${order.artKey}|${frameKey(frame)}|${String(order.vellum)}|${order.moving}`;
}

/** Stored vellums by what they are a picture of, so duplicates of a token and the same choice made again share one file. */
const stored = new WeakMap<App, Map<string, Promise<string | null>>>();

/**
 * The vault path of the stored vellum of `order`, written as a look's picture Atlas made (`writeLookPicture`), or null
 * where the token shows no art to lie behind. One made before for the same art, place and colour is used again while its
 * file is there.
 */
export async function storeVellum(app: App, order: VellumOrder): Promise<string | null> {
  const art = await order.art();
  const key = await orderKey(order, art);
  if (key === null) return null;
  let made = stored.get(app);
  if (!made) stored.set(app, made = new Map());
  const before = made.get(key);
  if (before) {
    const path = await before.catch(() => null);
    if (path !== null && app.vault.getAbstractFileByPath(path)) return path;
  }
  const writing = (async (): Promise<string | null> => {
    const picture = await vellumPicture({ ...order, art: () => Promise.resolve(art) }, STORED_VELLUM);
    if (!picture) return null;
    const bytes = await picture.arrayBuffer();
    return writeLookPicture(app, `${order.seed} vellum`, bytes, storedArtExtension(bytes));
  })();
  made.set(key, writing);
  writing.catch(() => { if (made.get(key) === writing) made.delete(key); });
  return writing;
}
