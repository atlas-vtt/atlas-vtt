import { hasPaintedShadow, subjectLightness } from './artSubject';
import type { FrameBackdrop } from './imageJob';
import type { Rect } from './imageLayout';
import { dominantHue, paintVellum } from './vellum';

/**
 * Runs inside an image worker: the backdrop of a framed image, drawn before
 * the image so every pixel of the frame ends opaque. Nothing here may touch
 * the DOM or Obsidian.
 */

/** Side of the copy of the token its art's hue, lightness and ground shadow are read from. */
const ART_SAMPLE = 128;
/** Shown wherever an image backdrop leaves gaps and names no paper colour: the vellum's own warm tone. */
const PAPER = 0xf6efe0;

/** The soft shadows of the approved token look, at a frame of 768 pixels; they scale with the frame. */
const DROP_SHADOW = { blur: 16, alpha: 0.4, drop: 0.014 };
const CONTACT_SHADOW = { blur: 6, alpha: 0.18 };
/**
 * Art that brings its own painted ground shadow keeps this share of the drop
 * shadow: two shadows under one creature read as a smudge. The contact shadow
 * stays, as subtle as ever.
 */
export const PAINTED_SHADOW_DROP = 0.25;

interface ArtReading {
  hue: number | null;
  lightness: number | null;
  paintedShadow: boolean;
}

/**
 * What the vellum follows of the art the token shows, from a small copy of the
 * frame (art the crop leaves out counts for nothing): its hue, its mean
 * lightness, and whether it brings a ground shadow of its own.
 */
function readArt(art: ImageBitmap | OffscreenCanvas, rect: Rect, frame: number): ArtReading {
  const sample = new OffscreenCanvas(ART_SAMPLE, ART_SAMPLE);
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { hue: null, lightness: null, paintedShadow: false };
  const scale = ART_SAMPLE / frame;
  ctx.drawImage(art, rect.left * scale, rect.top * scale, rect.width * scale, rect.height * scale);
  const pixels = ctx.getImageData(0, 0, ART_SAMPLE, ART_SAMPLE).data;
  return { hue: dominantHue(pixels), lightness: subjectLightness(pixels), paintedShadow: hasPaintedShadow(pixels, ART_SAMPLE, ART_SAMPLE) };
}

/**
 * The shadow `art` casts where it is drawn at `rect`, without the art: the art
 * is drawn wholly left of the frame, however far beyond the frame it reaches
 * (a crop of a large illustration), and its shadow moved back by that much.
 * Canvas shadows follow the art's alpha, so opaque art casts a square.
 */
function castShadow(ctx: OffscreenCanvasRenderingContext2D, art: ImageBitmap | OffscreenCanvas, rect: Rect, frame: number, shadow: { blur: number; alpha: number; drop?: number }): void {
  const scale = frame / 768;
  const away = Math.ceil(Math.max(0, rect.left + rect.width) + frame);
  ctx.save();
  ctx.shadowColor = `rgba(0, 0, 0, ${shadow.alpha})`;
  // A canvas shadow's blur is twice the deviation of the Gaussian it draws.
  ctx.shadowBlur = shadow.blur * scale * 2;
  ctx.shadowOffsetX = away;
  ctx.shadowOffsetY = Math.max(0, (shadow.drop ?? 0) * frame);
  ctx.drawImage(art, rect.left - away, rect.top, rect.width, rect.height);
  ctx.restore();
}

/**
 * Fills the frame with vellum tinted toward the art (or the backdrop's own `hue`) and set apart from it, or in its own colour (`rgb`), then the
 * art's soft shadows, unless the backdrop leaves them out (art that moves).
 */
function drawVellum(ctx: OffscreenCanvasRenderingContext2D, frame: number, vellum: Extract<FrameBackdrop, { kind: 'vellum' }>, art: ImageBitmap | OffscreenCanvas, rect: Rect): void {
  const reading = readArt(art, rect, frame);
  const dye = vellum.rgb ?? (vellum.hue === undefined ? reading.hue : vellum.hue);
  ctx.putImageData(new ImageData(paintVellum(frame, dye, vellum.seed, reading.lightness, vellum.tint), frame, frame), 0, 0);
  if (vellum.shadow === false) return;
  const drop = reading.paintedShadow ? { ...DROP_SHADOW, alpha: DROP_SHADOW.alpha * PAINTED_SHADOW_DROP } : DROP_SHADOW;
  castShadow(ctx, art, rect, frame, drop);
  castShadow(ctx, art, rect, frame, CONTACT_SHADOW);
}

async function decodeBackdrop(source: Blob | ImageBitmap): Promise<ImageBitmap> {
  return source instanceof ImageBitmap ? source : createImageBitmap(source);
}

function hexColour(rgb: number): string {
  return `#${(Math.round(rgb) & 0xffffff).toString(16).padStart(6, '0')}`;
}

/**
 * Draws `backdrop` across a `frame`-pixel square canvas whose art will stand at
 * `rect`. Every pixel is opaque afterwards, so the art drawn over it keeps it so.
 */
export async function drawBackdrop(
  ctx: OffscreenCanvasRenderingContext2D,
  frame: number,
  backdrop: FrameBackdrop,
  art: ImageBitmap | OffscreenCanvas,
  rect: Rect,
): Promise<void> {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = hexColour(backdrop.kind === 'colour' ? backdrop.rgb : backdrop.kind === 'vellum' ? PAPER : backdrop.kind === 'image' ? backdrop.paper ?? PAPER : backdrop.rgb ?? PAPER);
  ctx.fillRect(0, 0, frame, frame);
  ctx.restore();
  if (backdrop.kind === 'vellum') drawVellum(ctx, frame, backdrop, art, rect);
  if (backdrop.kind === 'image') {
    // Transparent parts of the backdrop, and the frame beyond its image, show the paper beneath.
    const image = await decodeBackdrop(backdrop.source);
    try {
      const [x0, y0, x1, y1] = backdrop.rect;
      ctx.drawImage(image, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0), 0, 0, frame, frame);
    } finally {
      image.close();
    }
  }
}
