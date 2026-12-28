import type { AlphaMask } from './openingClear';
import type { ImageFormat } from './imageDimensions';
import type { Rgb } from './oklab';

/**
 * Messages between the main thread and the image workers. Everything here is
 * structured-cloneable: Blobs are passed by reference, ImageBitmaps are
 * transferred.
 */

/**
 * Where an image sits in a square output frame, in frame units (1 = frame
 * width), origin at the frame's top-left. The height follows from the image's
 * aspect ratio, which only the worker knows once it has decoded the image.
 */
export interface Size {
  width: number;
  height: number;
}

export interface FramePlacement {
  centerX: number;
  centerY: number;
  /** Fraction of the frame occupied by the image's width, or its longer side with `fit: 'contain'`. */
  width: number;
  fit?: 'contain';
}

/**
 * What fills a frame behind its image, so the result is opaque: transparency
 * breaks a token's ring. `vellum` is the approved token look, tinted toward the
 * art's hue and seeded (by a record key) so each token gets its own skin;
 * `colour` is one 0xRRGGBB colour; `image` draws `rect` (x0, y0, x1, y1 in the
 * backdrop's pixels) of another image across the frame, such as the page
 * around the art, over `paper` (0xRRGGBB, the vellum's tone when unset) where
 * it leaves gaps; `paper` is the paper the art was cut out of where the frame
 * keyed it out (`keyPaper`), else `rgb` (the vellum's tone when unset).
 */
export type FrameBackdrop =
  | { kind: 'vellum'; seed: string; hue?: number | null | undefined; tint?: number | undefined; rgb?: Rgb | undefined; shadow?: boolean | undefined }
  | { kind: 'colour'; rgb: number }
  | { kind: 'paper'; rgb?: number | undefined }
  | { kind: 'image'; source: Blob | ImageBitmap; rect: readonly [number, number, number, number]; paper?: number | undefined };

/**
 * What a token's art shows through to what lies behind it: transparency of its own (`see-through`), plain paper
 * around it that can be cut out (`paper`), or neither, a painting that fills its frame (`opaque`).
 */
export type ArtSurface = 'see-through' | 'paper' | 'opaque';

export type ImageLayout =
  /** The whole image, scaled down (never up) to fit within the bounds and, if set, `maxPixels` in all. */
  | { kind: 'fit'; maxWidth: number; maxHeight: number; maxPixels?: number | undefined }
  /**
   * A square frame showing the image at `placement`; areas the image does not
   * cover stay transparent. The frame gets as many pixels as the source has
   * across it, clamped to `minSize`..`maxSize`. A backdrop fills those areas instead.
   * `keyPaper` cuts opaque art out of the plain paper around it (a creature
   * on a white page); `holdSubject` replaces a crop that would cut cut-out art
   * by one that holds all of it, in its middle.
   */
  | {
    kind: 'frame';
    placement: FramePlacement;
    minSize: number;
    maxSize: number;
    backdrop?: FrameBackdrop | undefined;
    keyPaper?: boolean | undefined;
    holdSubject?: boolean | undefined;
  }
  /**
   * The vellum behind a token's art, without the art: a frame `aspect` times as high as wide, sized as a frame is,
   * whose square around its middle holds the art at `placement`, which the art's hue and shadows follow (`keyPaper`:
   * cut out of its paper first).
   */
  | {
    kind: 'vellum';
    placement: FramePlacement;
    aspect: number;
    minSize: number;
    maxSize: number;
    vellum: Extract<FrameBackdrop, { kind: 'vellum' }>;
    keyPaper?: boolean | undefined;
  }
  /** What the art shows through (`ArtSurface`), and a copy of it at most `maxSize` a side: for art on paper, cut out. */
  | { kind: 'surface'; maxSize: number };

/** A smaller copy of the result. */
export interface ThumbnailSpec {
  /** Longer side in pixels; smaller images are not scaled up. */
  size: number;
  quality: number;
}

export interface ImageJob {
  /** Encoded image bytes (Blob or transferred ArrayBuffer), or a bitmap the main thread decoded for formats workers cannot read (SVG). */
  source: Blob | ArrayBuffer | ImageBitmap;
  /** Format read from the source's header on the main thread, sparing the worker a second header parse. */
  format?: ImageFormat | undefined;
  layout: ImageLayout;
  /** WebP quality, 0–1. */
  quality: number;
  /** Also render a thumbnail of the result, sparing a second decode later. */
  thumbnail?: ThumbnailSpec | undefined;
  /** Also render a copy to show on screen while the result is too large to display cheaply. */
  preview?: ThumbnailSpec | undefined;
  /** Also render a copy of the whole source, e.g. for a crop editor next to a cropped result. */
  sourcePreview?: ThumbnailSpec | undefined;
  /**
   * Decode a JPEG source at `decoded`, one of the sizes DCT scaling gives
   * (`jpegScaledSize`), instead of at its natural size `source`. The output is
   * sized as if the source had been decoded whole.
   */
  scaledDecode?: { source: Size; decoded: Size } | undefined;
  /**
   * The result is a derived file (a thumbnail, a cover), which is a WebP wherever
   * one can be encoded: a PNG or JPEG that needs no scaling is encoded too instead
   * of kept. A WebP source is still kept.
   */
  webpOnly?: boolean | undefined;
  /**
   * The source is larger than the browser decodes and is read in bands by Atlas' own decoder of
   * `format` instead: it is kept as it is, and its copies come from a decode at an eighth.
   */
  band?: { format: string } | undefined;
}

/** Pixel sizes of a source and of the smaller image a fit made of it. */
export interface ScaleDown {
  from: Size;
  to: Size;
}

export interface ImageJobResult {
  /**
   * WebP bytes (PNG for a picture wider or taller than a WebP can be, and for every picture where
   * the platform cannot encode WebP), or the source itself where a PNG, JPEG or WebP needed no
   * scaling (`webpOnly`: only a WebP). Its type and its bytes say which.
   */
  image: Blob;
  thumbnail: Blob | null;
  preview: Blob | null;
  sourcePreview: Blob | null;
  /** Set when the source had more pixels than its bounds, or a canvas of this device, allow and lost them. */
  scaledDown?: ScaleDown | undefined;
  /** Set for a frame. */
  frame?: FrameOutcome | undefined;
  /** Set for a vellum: the share of its inner disc the art leaves clear, as it lies on it. */
  clear?: number | undefined;
  /** Set for a `surface` job, whose `image` is the art's small copy, cut out of its paper where it was on paper. */
  surface?: ArtSurface | undefined;
  /** Set for a `surface` job: the art's alpha, as it is and cut out of its paper, for what it leaves clear of an opening. */
  masks?: SurfaceMasks | undefined;
}

/** A `surface` job's masks of the art (`openingClear.ts`): as it is, cut out of its paper (null where it was on none), and its size. */
export interface SurfaceMasks {
  size: Size;
  alpha: AlphaMask;
  cut: AlphaMask | null;
}

/** What a frame did with its art. */
export interface FrameOutcome {
  /** The art was cut out of the plain paper it was printed on. */
  keyedOut: boolean;
  /** That paper's colour (0xRRGGBB); null where nothing was keyed out. */
  paper: number | null;
  /** The crop the frame shows, which `holdSubject` may have widened. */
  placement: FramePlacement;
  /**
   * The cut-out subject's box in the source's pixels (left and top inclusive,
   * right and bottom exclusive), stray scraps left out; null where the art is
   * no cut-out (not keyed out, and not held as one).
   */
  subject: { left: number; top: number; right: number; bottom: number } | null;
}

export interface ImageJobRequest {
  id: number;
  job: ImageJob;
}

export type ImageJobResponse =
  | { id: number; ok: true; result: ImageJobResult }
  /**
   * `decodeFailed` means the worker could not read the source format; the main thread may decode it
   * instead. `unsupported` names why a band decoder refused the source (`BandUnsupportedReason`).
   */
  | { id: number; ok: false; message: string; decodeFailed: boolean; unsupported?: string | undefined };
