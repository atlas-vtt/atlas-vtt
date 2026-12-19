import { page } from 'vitest/browser';

export type Rgb = readonly [number, number, number];

/** The colour of each CSS pixel of the page as it is on screen now: a screenshot, read back. */
export async function screenPixels(): Promise<(x: number, y: number) => Rgb> {
  const shot = await page.screenshot({ save: false });
  const bytes = Uint8Array.from(atob(shot), (char) => char.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  const scale = image.width / window.innerWidth;
  return (x, y) => {
    const at = (Math.round(y * scale) * image.width + Math.round(x * scale)) * 4;
    return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
  };
}

/** Whether two colours differ by no more than `tolerance` in any channel. */
export const near = (a: Rgb, b: Rgb, tolerance = 2): boolean => a.every((channel, at) => Math.abs(channel - (b[at] ?? 0)) <= tolerance);
