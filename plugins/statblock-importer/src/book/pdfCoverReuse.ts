import type { PdfLayer } from '../source/pdfTypes';
import type { PageBitmap } from '../worker/protocol';

/** Yields two animation frames in a browser so a newly added book's panel can start its page-0 render first. */
export function afterPanelFrame(): Promise<void> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function' || typeof OffscreenCanvas === 'undefined') return Promise.resolve();
  return new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
}

/** Converts an existing `ImageBitmap` (without closing it) into a PNG scaled to `width` pixels wide. */
export async function scaledCoverPng(bitmap: PageBitmap, width: number): Promise<ArrayBuffer | null> {
  if (!bitmap.bitmap || bitmap.bitmap.width <= 0 || bitmap.bitmap.height <= 0) return null;
  if (bitmap.bitmap.width < width * 0.9 || typeof OffscreenCanvas === 'undefined') return null;
  const height = Math.max(1, Math.round((width * bitmap.bitmap.height) / bitmap.bitmap.width));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(bitmap.bitmap, 0, 0, width, height);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

/** Extracts only the layer visibility overrides that differ from each layer's PDF default. */
export function layerOverridesOf(layers: readonly PdfLayer[]): Readonly<Record<string, boolean>> {
  const overrides: Record<string, boolean> = {};
  for (const layer of layers) {
    if (layer.visible !== layer.defaultVisible) overrides[layer.name] = layer.visible;
  }
  return overrides;
}
