/** How long an open waits for a cover not yet decoded before the panel comes in without it. */
export const DECODE_WAIT_MS = 150;

/**
 * The covers a flight may show, decoded ahead: a flight starts only on a picture the browser can draw at once, so
 * its first frame is never an empty face. A cover is known by its address and decoded once; one that fails stays failed.
 */
export class CoverPictures {
  private readonly decoding = new Map<string, Promise<number | null>>();
  private readonly ratios = new Map<string, number>();
  private readonly pictures = new Map<string, HTMLImageElement>();

  /** The width over height of `src` once decoded; null until then, or where it cannot be. */
  ratio(src: string): number | null {
    return this.ratios.get(src) ?? null;
  }

  /** The decoded picture of `src`; null until it is. */
  picture(src: string): HTMLImageElement | null {
    return this.pictures.get(src) ?? null;
  }

  /** Decodes `src` in `doc`'s window; its width over height, null where it cannot be decoded. */
  decode(src: string, doc: Document): Promise<number | null> {
    const known = this.decoding.get(src);
    if (known) return known;
    const Picture = doc.defaultView?.Image;
    if (!Picture) return Promise.resolve(null);
    const picture = new Picture();
    picture.src = src;
    const decoded = Promise.resolve().then(() => picture.decode()).then(() => {
      if (picture.naturalWidth <= 0 || picture.naturalHeight <= 0) return null;
      const ratio = picture.naturalWidth / picture.naturalHeight;
      this.ratios.set(src, ratio);
      this.pictures.set(src, picture);
      return ratio;
    }, () => null);
    this.decoding.set(src, decoded);
    return decoded;
  }

  /** `decode`, but answering null once `ms` have passed without it: an open does not wait longer for its flight. */
  decodeWithin(src: string, doc: Document, ms = DECODE_WAIT_MS): Promise<number | null> {
    const view = doc.defaultView;
    if (!view) return Promise.resolve(null);
    return new Promise((resolve) => {
      const late = view.setTimeout(() => resolve(null), ms);
      void this.decode(src, doc).then((ratio) => {
        view.clearTimeout(late);
        resolve(ratio);
      });
    });
  }
}
