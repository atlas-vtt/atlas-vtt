import { cdp } from 'vitest/browser';

/**
 * The screen at its device pixels, and the real mouse, through the browser's own protocol (Chromium's): a test sets the
 * device pixel ratio, reads every device pixel as the compositor drew it, and presses and moves the mouse as a hand
 * does, so the page sees trusted pointer events and pointer capture.
 */

interface Protocol {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
}

const protocol = (): Protocol => cdp() as unknown as Protocol;

/** Where a point of this frame's client area lies in the runner's page, which shows the frame scaled. */
function inRunner(x: number, y: number): { x: number; y: number } {
  const host = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  return { x: host.left + (x * host.width) / window.innerWidth, y: host.top + (y * host.height) / window.innerHeight };
}

/** The window `width` by `height` CSS pixels at `ratio` device pixels to the CSS pixel. */
export async function deviceRatio(ratio: number, width: number, height: number): Promise<void> {
  await protocol().send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: ratio, mobile: false });
  await new Promise((done) => setTimeout(done, 100));
}

export type Rgb = readonly [number, number, number];

/** The screen as drawn now, read at device pixels. */
export interface DeviceShot {
  readonly ratio: number;
  /** The colour of the device pixel at `column`, `row`. */
  readonly pixel: (column: number, row: number) => Rgb;
  /** Where a point of this frame's client area, in CSS pixels, lies in device pixels (not rounded). */
  readonly device: (x: number, y: number) => { readonly x: number; readonly y: number };
}

export async function deviceShot(): Promise<DeviceShot> {
  const { data } = await protocol().send('Page.captureScreenshot', { format: 'png' }) as { data: string };
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, image.width, image.height).data;
  const ratio = window.devicePixelRatio;
  return {
    ratio,
    pixel: (column, row) => {
      const index = (row * image.width + column) * 4;
      return [pixels[index] ?? 0, pixels[index + 1] ?? 0, pixels[index + 2] ?? 0];
    },
    device: (x, y) => {
      const point = inRunner(x, y);
      return { x: point.x * ratio, y: point.y * ratio };
    },
  };
}

type MouseType = 'mouseMoved' | 'mousePressed' | 'mouseReleased';

/** The real mouse, at points of this frame's client area; `held` while its left button is down. */
export function mouseAt(type: MouseType, x: number, y: number, held: boolean): Promise<unknown> {
  return protocol().send('Input.dispatchMouseEvent', { type, ...inRunner(x, y), button: type === 'mouseMoved' && !held ? 'none' : 'left', buttons: held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
}
