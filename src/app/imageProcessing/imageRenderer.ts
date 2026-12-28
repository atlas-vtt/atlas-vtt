import type { FrameBackdrop, FrameOutcome, ImageJob, ImageJobResult, ImageLayout, ThumbnailSpec } from './imageJob';
import { bandDecoderFor } from './band/bandDecoders';
import { reducedSize } from './band/bandTypes';
import { drawingCanvas, fittingCanvas, learnCanvasLimit, releaseCanvas } from './canvasLimit';
import { decodable } from './decodeLimits';
import { encodeImage } from './imageEncoder';
import { drawBackdrop } from './frameBackdrop';
import { frameArt } from './frameArt';
import { readSurface, renderVellum } from './vellumRender';
import { fitSize, frameImageRect, frameSize, scaleDown, type Size } from './imageLayout';
import { headerOf, imageHeader, type ImageFormat } from './imageDimensions';

const KEPT_FORMATS: ReadonlySet<ImageFormat> = new Set(['png', 'jpeg', 'webp']);

/**
 * Runs inside an image worker: one decode per job, scaling on a 2D canvas,
 * encoding on the worker's thread (browsers encode on the CPU only; `encodeImage`
 * says in which format). Nothing here may touch the DOM or Obsidian.
 */

/** Raised when the worker cannot read the source format, so the main thread can decode it instead. */
export class SourceDecodeError extends Error {}

type Drawable = ImageBitmap | OffscreenCanvas;
type RenderSource = Drawable | VideoFrame;

function isVideoFrame(source: RenderSource): source is VideoFrame {
  return 'displayWidth' in source;
}

function sourceSize(source: RenderSource): Size {
  return isVideoFrame(source) ? { width: source.displayWidth, height: source.displayHeight } : { width: source.width, height: source.height };
}

/** Decodes on this worker's thread via WebCodecs `ImageDecoder` (JPEG 1/8 DCT scaling, and contention-free PNG/WebP fits). */
async function decodeWithImageDecoder(source: Blob | ArrayBuffer, type: string, desired?: Size): Promise<VideoFrame | null> {
  if (typeof ImageDecoder === 'undefined') return null;
  const data = source instanceof ArrayBuffer ? source : await source.arrayBuffer();
  const decoder = new ImageDecoder({ data, type, ...(desired && { desiredWidth: desired.width, desiredHeight: desired.height }) });
  try {
    return (await decoder.decode()).image;
  } finally {
    decoder.close();
  }
}

async function decode(job: ImageJob): Promise<ImageBitmap | VideoFrame> {
  const { source, scaledDecode, format, layout } = job;
  if (source instanceof ImageBitmap) return source;
  // The main thread refuses such a source before it gets here; a decoder asked anyway would end the process.
  if (scaledDecode && !decodable(scaledDecode.source)) throw new Error('The image is too large to decode.');
  try {
    // Only for a derived small copy (`webpOnly`), of which a list asks for many at once: what an import stores is decoded as every view decodes it.
    const mime = scaledDecode ? 'image/jpeg' : job.webpOnly && layout.kind === 'fit' && (format === 'png' || format === 'webp') ? `image/${format}` : null;
    if (mime) {
      const frame = await decodeWithImageDecoder(source, mime, scaledDecode?.decoded).catch(() => null);
      if (frame) {
        if (layout.kind === 'fit') return frame;
        try { return await createImageBitmap(frame); } finally { frame.close(); }
      }
    }
    return await createImageBitmap(source instanceof Blob ? source : new Blob([source]));
  } catch (error) {
    throw new SourceDecodeError(error instanceof Error ? error.message : 'Could not decode the image.');
  }
}

/**
 * The browser picks the backing: with GPU raster the scaling runs on the GPU
 * and only the small result is read back for encoding, which measured faster
 * than a software canvas. `high` is Chromium's best downscaling filter; the
 * canvas default, `low`, aliases.
 */
function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create a drawing surface for the image.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** `source` at half its size: drawn on a canvas, or resized without one where a canvas that large draws nothing. */
async function halved(source: RenderSource): Promise<Drawable> {
  const { width, height } = sourceSize(source);
  const half = { width: Math.round(width / 2), height: Math.round(height / 2) };
  const canvas = drawingCanvas(half);
  if (!canvas) return createImageBitmap(source, { resizeWidth: half.width, resizeHeight: half.height, resizeQuality: 'high' });
  context(canvas).drawImage(source, 0, 0, half.width, half.height);
  return canvas;
}

/**
 * `source` halved until it is less than four times `size`, so the final draw
 * reduces it at most fourfold. A single draw over a larger reduction samples
 * too few source pixels and aliases.
 */
async function reduced<T extends RenderSource>(source: T, size: Size): Promise<T | Drawable> {
  let current: T | Drawable = source;
  for (let currentSize = sourceSize(current); Math.min(currentSize.width / size.width, currentSize.height / size.height) >= 4; currentSize = sourceSize(current)) {
    const half = await halved(current);
    freeIntermediate(current, source);
    current = half;
  }
  return current;
}

/** Releases a halving step's pixels now instead of at garbage collection; for maps they are tens of megabytes. */
function freeIntermediate(drawable: RenderSource, source: RenderSource): void {
  if (drawable === source) return;
  if (drawable instanceof OffscreenCanvas) releaseCanvas(drawable);
  else drawable.close();
}

/** `source` drawn at `size`, or at the largest fit of it this realm's canvases draw at (`canvasLimit.ts`). */
async function renderFit(source: RenderSource, size: Size): Promise<OffscreenCanvas> {
  const canvas = fittingCanvas(size);
  const scaled = await reduced(source, canvas);
  context(canvas).drawImage(scaled, 0, 0, canvas.width, canvas.height);
  freeIntermediate(scaled, source);
  return canvas;
}

/** A `paper` backdrop is the paper the art was cut out of, else its own colour. */
function resolvedBackdrop(backdrop: FrameBackdrop | undefined, paper: number | null): FrameBackdrop | undefined {
  if (backdrop?.kind !== 'paper') return backdrop;
  return paper !== null ? { kind: 'colour', rgb: paper } : backdrop.rgb !== undefined ? { kind: 'colour', rgb: backdrop.rgb } : backdrop;
}

interface RenderedFrame {
  canvas: OffscreenCanvas;
  outcome?: FrameOutcome;
  /** A vellum's: the share of its inner disc the art leaves clear. */
  clear?: number;
}

async function renderFrame(bitmap: ImageBitmap, layout: Extract<ImageLayout, { kind: 'frame' }>): Promise<RenderedFrame> {
  const { art, paper, placement, subject } = frameArt(bitmap, layout);
  const frame = frameSize(bitmap, placement, layout.minSize, layout.maxSize);
  const rect = frameImageRect(bitmap, placement, frame);
  const canvas = new OffscreenCanvas(frame, frame);
  const scaled = await reduced(art, rect);
  const ctx = context(canvas);
  const backdrop = resolvedBackdrop(layout.backdrop, paper);
  if (backdrop) await drawBackdrop(ctx, frame, backdrop, scaled, rect);
  ctx.drawImage(scaled, rect.left, rect.top, rect.width, rect.height);
  freeIntermediate(scaled, art);
  freeIntermediate(art, bitmap);
  return { canvas, outcome: { keyedOut: paper !== null, paper, placement, subject } };
}

function scaledCopy(source: RenderSource, spec: ThumbnailSpec): Promise<OffscreenCanvas> {
  return renderFit(source, fitSize(sourceSize(source), { kind: 'fit', maxWidth: spec.size, maxHeight: spec.size }));
}

async function renderCopy(source: RenderSource, spec: ThumbnailSpec | undefined): Promise<Blob | null> {
  return spec ? encodeImage(await scaledCopy(source, spec), spec.quality) : null;
}

/**
 * The thumbnail and preview of `output`. A preview at least as large as the
 * thumbnail is its source, so a large map is reduced once rather than twice.
 */
async function renderCopies(output: RenderSource, job: ImageJob): Promise<Pick<ImageJobResult, 'thumbnail' | 'preview'>> {
  const previewCanvas = job.preview ? await scaledCopy(output, job.preview) : null;
  const preview = previewCanvas && job.preview ? await encodeImage(previewCanvas, job.preview.quality) : null;
  const thumbnailSource = previewCanvas && job.thumbnail && Math.max(previewCanvas.width, previewCanvas.height) >= job.thumbnail.size
    ? previewCanvas : output;
  const thumbnail = job.thumbnail ? await encodeImage(await scaledCopy(thumbnailSource, job.thumbnail), job.thumbnail.quality) : null;
  return { thumbnail, preview };
}

/**
 * A source that needs no scaling is kept as it is: re-encoding would only lose quality, and
 * players notice. Only formats every Atlas view shows are kept; others (GIF, BMP) are encoded,
 * and so is everything but a WebP where the job's result is a derived file (`webpOnly`).
 */
async function keepsSource(job: ImageJob, source: Blob | ArrayBuffer, decoded: Size): Promise<boolean> {
  if (!fitsAsItIs(decoded, job.layout)) return false;
  const format = job.format ?? (source instanceof ArrayBuffer ? headerOf(new DataView(source))?.format : (await imageHeader(source))?.format);
  return job.webpOnly ? format === 'webp' : format !== undefined && KEPT_FORMATS.has(format);
}

/**
 * The natural size of the source as it is shown. Header sizes are stored
 * sizes, while decoders apply a JPEG's EXIF rotation: a bitmap decoded with
 * swapped sides is a turned image. The bitmap has the scaled size, or the
 * full one where `ImageDecoder` is missing and the JPEG was decoded whole.
 */
function shownSource(decodedSize: Size, scaledDecode: ImageJob['scaledDecode']): Size {
  if (!scaledDecode) return decodedSize;
  const { source, decoded } = scaledDecode;
  const swaps = (size: Size): boolean => decodedSize.width === size.height && decodedSize.height === size.width;
  const turned = decodedSize.width !== decodedSize.height && (swaps(decoded) || swaps(source));
  return turned ? { width: source.height, height: source.width } : source;
}

/** A fit is sized from the natural source, so a JPEG decoded at a smaller scale comes out as a whole decode would. */
async function render(bitmap: ImageBitmap | VideoFrame, source: Size, layout: Exclude<ImageLayout, { kind: 'surface' }>): Promise<RenderedFrame> {
  if (layout.kind === 'fit') return { canvas: await renderFit(bitmap, fitSize(source, layout)) };
  if (!(bitmap instanceof ImageBitmap)) throw new Error('Frame and vellum jobs require an ImageBitmap.');
  if (layout.kind === 'vellum') return renderVellum(bitmap, layout, reduced);
  return renderFrame(bitmap, layout);
}

/** What art shows through (`readSurface`), its small copy the result's image. */
async function renderSurface(bitmap: ImageBitmap, layout: Extract<ImageLayout, { kind: 'surface' }>, quality: number): Promise<ImageJobResult> {
  const { surface, copy, masks } = await readSurface(bitmap, layout.maxSize, reduced);
  return { image: await encodeImage(copy, quality), thumbnail: null, preview: null, sourcePreview: null, surface, masks };
}

/**
 * A bitmap that needs no scaling (a generated map), encoded as it is: handed to a canvas instead of
 * drawn onto one, so its pixels are neither copied nor held twice. Its size is one this device draws
 * on: every bitmap a job brings came off a canvas that was asked (`rasterize`, the dungeon worker's
 * `mapCanvas`), and a canvas that is handed its picture has nothing to be asked for.
 */
async function encodeAsItIs(bitmap: ImageBitmap, job: ImageJob): Promise<ImageJobResult> {
  const sourcePreview = await renderCopy(bitmap, job.sourcePreview);
  const copies = await renderCopies(bitmap, job);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const renderer = canvas.getContext('bitmaprenderer');
  if (!renderer) throw new Error('Could not create a drawing surface for the image.');
  renderer.transferFromImageBitmap(bitmap);
  return { image: await encodeImage(canvas, job.quality), sourcePreview, ...copies };
}

function fitsAsItIs(size: Size, layout: ImageLayout): boolean {
  if (layout.kind !== 'fit') return false;
  const fitted = fitSize(size, layout);
  return fitted.width === size.width && fitted.height === size.height;
}

/**
 * A source the browser cannot decode, read in bands at an eighth of its size. A map it fits as it
 * is (the layout is a map's) is kept, its thumbnail and preview made from the eighth; anything
 * smaller (a thumbnail of a vault image, a cover, token art) is fit from the eighth, which holds
 * every pixel such a fit needs, and encoded like any scaled picture.
 */
async function renderBandJob(job: ImageJob, band: { format: string }): Promise<ImageJobResult> {
  if (job.source instanceof ImageBitmap || job.layout.kind !== 'fit') throw new Error('A band job needs the image bytes and a fit.');
  const decoder = bandDecoderFor(band.format);
  if (!decoder) throw new Error(`No band decoder reads ${band.format}.`);
  const bytes = new Uint8Array(job.source instanceof ArrayBuffer ? job.source : await job.source.arrayBuffer());
  const natural = decoder.inspect(bytes);
  const { width, height } = reducedSize(natural, 8);
  const pixels = new Uint8ClampedArray(width * height * 4);
  await decoder.decode(bytes, { reduce: 8, onBand: (rows) => { pixels.set(rows.data.subarray(0, rows.rows * width * 4), rows.y * width * 4); } });
  const reduced = await createImageBitmap(new ImageData(pixels, width, height));
  try {
    const sourcePreview = await renderCopy(reduced, job.sourcePreview);
    const target = fitSize(natural, job.layout);
    const kept = target.width === natural.width && target.height === natural.height;
    if (kept && !job.webpOnly) {
      const keptBlob = job.source instanceof Blob ? job.source : new Blob([job.source], { type: `image/${band.format}` });
      return { image: keptBlob, sourcePreview, ...await renderCopies(reduced, job) };
    }
    if (target.width > width || target.height > height) throw new Error(`A fit of ${target.width} × ${target.height} needs more than an eighth of the image.`);
    const canvas = await renderFit(reduced, target);
    return { image: await encodeImage(canvas, job.quality), sourcePreview, ...await renderCopies(canvas, job), scaledDown: scaleDown(job.layout, natural, canvas) };
  } finally {
    reduced.close();
  }
}

export async function renderImageJob(job: ImageJob): Promise<ImageJobResult> {
  await learnCanvasLimit();
  if (job.band) return renderBandJob(job, job.band);
  const bitmap = await decode(job);
  try {
    const decoded = sourceSize(bitmap);
    if (job.source instanceof ImageBitmap && bitmap instanceof ImageBitmap && fitsAsItIs(decoded, job.layout)) return await encodeAsItIs(bitmap, job);
    const source = shownSource(decoded, job.scaledDecode);
    const sourcePreview = await renderCopy(bitmap, job.sourcePreview);
    if (!(job.source instanceof ImageBitmap) && !job.scaledDecode && await keepsSource(job, job.source, decoded)) {
      const keptBlob = job.source instanceof Blob ? job.source : new Blob([job.source], { type: `image/${job.format ?? 'webp'}` });
      return { image: keptBlob, sourcePreview, ...await renderCopies(bitmap, job) };
    }
    if (job.layout.kind === 'surface') {
      if (!(bitmap instanceof ImageBitmap)) throw new Error('Surface jobs require an ImageBitmap.');
      return await renderSurface(bitmap, job.layout, job.quality);
    }
    const { canvas, outcome, clear } = await render(bitmap, source, job.layout);
    const scaledDown = scaleDown(job.layout, source, canvas);
    // The output no longer needs the decoded source; free it before the slow encode.
    bitmap.close();
    try {
      return { image: await encodeImage(canvas, job.quality), sourcePreview, ...await renderCopies(canvas, job), scaledDown, ...(outcome && { frame: outcome }), ...(clear !== undefined && { clear }) };
    } finally {
      releaseCanvas(canvas);
    }
  } finally {
    bitmap.close();
  }
}
