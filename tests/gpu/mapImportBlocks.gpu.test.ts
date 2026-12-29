import { Ticker, WebGLRenderer } from 'pixi.js';
import { afterAll, expect, it } from 'vitest';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { convertForPreview } from '../../src/app/packages/components/asset-manager/token-creator/tokenImages';
import { disposeImageProcessing } from '../../src/app/imageProcessing/imageProcessing';
import { ArtBatch } from '../../src/app/services/storedArt';
import { MosaicCanvasLayer, type TesseraSource } from '../../src/app/pixi/mosaicCanvas/MosaicCanvasLayer';
import { TesseraTextureCache } from '../../src/app/pixi/mosaicCanvas/tesseraTextureCache';
import { TesseraDecoderClient } from '../../src/app/pixi/mosaicCanvas/TesseraDecoderClient';
import { tesseraDatabaseName } from '../../src/app/pixi/mosaicCanvas/indexedDbTesseraBackend';
import { orientedJpeg, pngExif } from '../helpers/orientedImages';

afterAll(disposeImageProcessing);

/** Numbered 512 px squares with unique colours and an asymmetric stripe so a mirrored tile also fails. */
async function blocks(width: number, height: number, orientation: number, format: string): Promise<File> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 200px sans-serif';
  let n = 0;
  for (let y = 0; y < height; y += 512) {
    for (let x = 0; x < width; x += 512) {
      ctx.fillStyle = `hsl(${++n * 137.5} 80% 42%)`;
      ctx.fillRect(x, y, 512, 512);
      ctx.fillStyle = 'white';
      ctx.fillText(String(n), x + 120, y + 320);
      ctx.fillRect(x, y, 510, 5);
    }
  }
  if (format === 'PNG') {
    const png = await canvas.convertToBlob({ type: 'image/png' });
    return new File([png.slice(0, 33), pngExif(orientation), png.slice(33)], 'blocks.png', { type: 'image/png' });
  }
  return new File([await orientedJpeg(canvas, orientation)], 'blocks.jpg', { type: 'image/jpeg' });
}

function pixels(source: CanvasImageSource, width: number, height: number): Uint8ClampedArray {
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  return ctx.getImageData(0, 0, width, height).data;
}

function largestDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let err = 0;
  for (let i = 0; i < a.length; i++) err = Math.max(err, Math.abs(a[i]! - b[i]!));
  return err;
}

async function draw(source: TesseraSource, renderer: WebGLRenderer): Promise<Uint8ClampedArray> {
  const { width, height } = source.pyramid;
  const ticker = new Ticker();
  const view = { rect: { x: 0, y: 0, width, height }, worldPerScreenPixel: 1 };
  const requestRender = (): void => undefined;
  const cache = new TesseraTextureCache({ ticker, renderer, requestRender });
  const layer = new MosaicCanvasLayer({ source, cache, ticker, requestRender, camera: () => view, drawAtOnce: () => true });
  try {
    let ready = false;
    void layer.whenReady(view, 20_000).then(() => { ready = true; });
    for (let t = 16; !ready && t < 16 * 2000; t += 16) {
      ticker.update(t);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(ready).toBe(true);
    renderer.render(layer.container);
    return pixels(renderer.canvas, width, height);
  } finally {
    layer.destroy();
    cache.destroy();
    ticker.destroy();
  }
}

it.each([
  ['JPEG', 2048, 1536, 1], ['JPEG', 1024, 1024, 1], ['JPEG', 4096, 3072, 1], ['JPEG', 2040, 1530, 1], ['JPEG', 2047, 1535, 1],
  ['JPEG', 2048, 1536, 2], ['JPEG', 2048, 1536, 3], ['JPEG', 2048, 1536, 4],
  ['JPEG', 1024, 1024, 5], ['JPEG', 1024, 1024, 6], ['JPEG', 1024, 1024, 7], ['JPEG', 1024, 1024, 8],
  ['PNG', 2048, 1536, 3], ['PNG', 1024, 1024, 6],
] as const)('shows the imported %s %i × %i (orientation %i) on first open and from the cache', async (format, width, height, orientation) => {
  const { app } = createInMemoryApp();
  app.appId = `map-${crypto.randomUUID()}`;
  const file = await blocks(width, height, orientation, format);
  const { image, preview } = await convertForPreview(file, 'map', false);
  expect(preview).toBeTruthy();
  const stored = await new ArtBatch(app, null).write({ name: 'blocks', bytes: await image.arrayBuffer() });
  const vaultFile = app.vault.getFileByPath(stored.imagePath)!;
  const read = (): Promise<ArrayBuffer> => app.vault.readBinary(vaultFile);
  const bytes = new Uint8Array(await read());
  expect(bytes.length).toBe(file.size);
  expect(new Uint8Array(await file.arrayBuffer()).every((v, i) => v === bytes[i])).toBe(true);
  const identity = { path: stored.imagePath, size: vaultFile.stat.size, mtime: vaultFile.stat.mtime };
  const original = await createImageBitmap(file);
  const expected = pixels(original, width, height);
  original.close();
  const renderer = new WebGLRenderer();
  await renderer.init({ width, height, resolution: 1, preserveDrawingBuffer: true });
  try {
    const client = TesseraDecoderClient.forApp(app);
    const first = await client.open(read, identity);
    const cold = await draw({ pyramid: first.pyramid, key: first.hash, requestTessera: (ref, signal) => client.tessera(first.handle, ref, signal) }, renderer);
    expect.soft(largestDifference(expected, cold)).toBeLessThanOrEqual(2);
    expect(await client.prebuild(read, identity)).toBe(true);
    client.close(first.handle);
    TesseraDecoderClient.release(app);
    const cached = TesseraDecoderClient.forApp(app);
    const second = await cached.open(() => { throw new Error('cache miss'); }, identity);
    const warm = await draw({ pyramid: second.pyramid, key: second.hash, requestTessera: (ref, signal) => cached.tessera(second.handle, ref, signal) }, renderer);
    const overview = await cached.overview(second.handle, width);
    const composed = pixels(overview, width, height);
    overview.close();
    cached.close(second.handle);
    expect.soft(largestDifference(expected, composed)).toBeLessThanOrEqual(2);
    expect(largestDifference(expected, warm)).toBeLessThanOrEqual(2);
  } finally {
    renderer.destroy();
    TesseraDecoderClient.release(app);
    indexedDB.deleteDatabase(tesseraDatabaseName(app.appId));
  }
});
