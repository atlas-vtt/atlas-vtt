import type { Rect } from '../../src/geometry/rect';
import type { ImageDraw } from '../../src/source/pdfTypes';
import type { PageBitmap } from '../../src/worker/protocol';
import { PAGE } from '../ui/pageTurnScene';

/** The images each page of an invented book draws, by page. */
export type PageDraws = Readonly<Record<number, readonly ImageDraw[]>>;

/** An invented picture: a sky over hills, unlike its neighbours by `seed`. */
function paint(context: OffscreenCanvasRenderingContext2D, [x0, y0, x1, y1]: Rect, seed: number): void {
  const sky = context.createLinearGradient(0, y0, 0, y1);
  sky.addColorStop(0, ['#6f9fc9', '#c98f5f', '#7a6fb8'][seed % 3] ?? '#6f9fc9');
  sky.addColorStop(1, '#efe3c6');
  context.fillStyle = sky;
  context.fillRect(x0, y0, x1 - x0, y1 - y0);
  context.fillStyle = ['#46663a', '#5b4a35', '#2f4c5c'][seed % 3] ?? '#46663a';
  context.beginPath();
  context.moveTo(x0, y1);
  for (let step = 0; step <= 8; step++) context.lineTo(x0 + ((x1 - x0) * step) / 8, y0 + (y1 - y0) * (0.55 + 0.2 * Math.sin(step * 1.3 + seed)));
  context.lineTo(x1, y1);
  context.fill();
}

/** The pages with their images drawn on them where they show, as a book's pictures are. */
export async function withPictures(pages: readonly PageBitmap[], draws: PageDraws): Promise<PageBitmap[]> {
  return Promise.all(pages.map(async (page, index) => {
    const on = draws[index]?.filter((draw) => draw.kind === 'image' && draw.visible) ?? [];
    if (on.length === 0 || !page.bitmap) return page;
    const canvas = new OffscreenCanvas(page.width, page.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.drawImage(page.bitmap, 0, 0);
    const across = page.width / PAGE.width;
    on.forEach((draw, seed) => {
      const [x0, y0, x1, y1] = draw.visible ?? draw.bbox;
      paint(context, [x0 * across, y0 * across, x1 * across, y1 * across], index + seed);
    });
    return { ...page, bitmap: await createImageBitmap(canvas) };
  }));
}
