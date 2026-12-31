import type { Image, Shade } from 'mupdf';

/**
 * MuPDF.js (1.28.1, and its master at the end of 2026) hands a JS device's `fillShade` a shade it took no reference of
 * its own for, yet registers the wrapper to drop one when it is collected. That drop frees a shade the document's
 * resource store still holds, and a later run of the page reads freed memory ("Unexpected mesh type 0"). This forgets
 * the wrapper's drop, so a borrowed shade is never dropped: call it first thing in `fillShade`, and never `destroy` the
 * shade. Images, paths, texts, stroke states and colour spaces come kept and are not borrowed.
 */
export function borrowedShade(shade: Shade): Shade {
  const finalizer: unknown = Reflect.get(shade.constructor, '_finalizer');
  if (finalizer instanceof FinalizationRegistry) finalizer.unregister(shade);
  return shade;
}

/**
 * An image's soft mask, to be destroyed by the caller. MuPDF.js takes two references of it (in `getMask` and again in the
 * wrapper it makes) and drops one, so the mask of every image looked at stayed in memory for good: the other goes here.
 */
export function maskOfImage(image: Image): Image | null {
  const mask = image.getMask();
  const drop: unknown = mask && Reflect.get(mask.constructor, '_drop');
  if (typeof drop === 'function') Reflect.apply(drop, undefined, [mask!.pointer]);
  return mask;
}
