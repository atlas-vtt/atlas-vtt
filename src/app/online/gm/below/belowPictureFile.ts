import type { App } from 'obsidian';
import { imageToWorld, imageWorldRect, worldToImage, type ImageSize, type MapStretch } from '../../../grid/mapStretch';
import { readLevelArt } from '../../../pixi/lighting/belowLevelsHost';
import { mapImageSourceFor } from '../../../MapLoader';
import { VIEWED, VOID, type LevelStack } from '../../../levels/levelStack';
import { roofPlacement } from '../../../levels/roofs';
import { snapshotGrid, type SnapshotGrid } from '../../../pixi/lighting/levels/belowSnapshot';
import { MosaicCanvasService } from '../../../pixi/mosaicCanvas/MosaicCanvasService';
import { windowOver } from '../../../pixi/mosaicCanvas/pyramid';
import type { BelowPicture, BelowPictureRequest, BelowPictures } from './belowPicture.ts';

/** How sharp the floors below are kept: they are drawn at a world pixel at best, as on the GM's own map. */
const QUALITY = 0.9;
/** The grey of each value of the stack: far enough apart that a browser that changes what it reads back by a shade still tells them. */
const STEP = 85;

type Context = OffscreenCanvasRenderingContext2D;

function canvasOf(width: number, height: number): Context {
  const context = new OffscreenCanvas(width, height).getContext('2d');
  if (context === null) throw new Error('No canvas to draw the floors below on');
  return context;
}

const greyOf = (value: number): number => (value === VOID ? 255 : value * STEP);

/** `cells` as an opaque image, a pixel a texel, each in the shade `shade` gives it. */
function rasterOf({ box, cells }: LevelStack, shade: (value: number) => readonly [grey: number, alpha: number]): Context {
  const { columns, rows } = box!;
  const context = canvasOf(columns, rows);
  const image = context.createImageData(columns, rows);
  const pixels = new Uint32Array(image.data.buffer);
  const known = new Map<number, number>();
  for (let i = 0; i < cells.length; i++) {
    const value = cells[i]!;
    let pixel = known.get(value);
    if (pixel === undefined) {
      const [grey, alpha] = shade(value);
      const bytes = new Uint8ClampedArray([grey, grey, grey, alpha]);
      known.set(value, (pixel = new Uint32Array(bytes.buffer)[0]!));
    }
    pixels[i] = pixel;
  }
  context.putImageData(image, 0, 0);
  return context;
}

/** Draws the part of a map image that lies in the snapshot, where `placed` puts an image of its size; that size, or null where there is no image. */
async function drawImage(app: App, context: Context, path: string | null, placed: (size: ImageSize) => MapStretch, gridSize: number | undefined, grid: SnapshotGrid): Promise<ImageSize | null> {
  const source = mapImageSourceFor(app, path, gridSize);
  if (source.kind !== 'file' && source.kind !== 'video') return null;
  const service = MosaicCanvasService.forApp(app);
  const opened = await service.open(source.file);
  try {
    const { width, height } = opened.pyramid;
    const size: ImageSize = { width, height };
    const placement = placed(size);
    const stackTexel = grid.texel * grid.sub;
    const [left, top, right, bottom] = [grid.x * stackTexel, grid.y * stackTexel, (grid.x + grid.columns) * stackTexel, (grid.y + grid.rows) * stackTexel];
    const corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => worldToImage({ x: x!, y: y! }, size, placement));
    const x = Math.max(0, Math.floor(Math.min(...corners.map((corner) => corner.x))));
    const y = Math.max(0, Math.floor(Math.min(...corners.map((corner) => corner.y))));
    const rect = { x, y, width: Math.min(width, Math.ceil(Math.max(...corners.map((corner) => corner.x)))) - x, height: Math.min(height, Math.ceil(Math.max(...corners.map((corner) => corner.y)))) - y };
    if (rect.width <= 0 || rect.height <= 0) return size;
    // As many pixels as the snapshot shows of it, never more than the image has.
    const world = imageWorldRect(size, placement);
    const scale = Math.min(1, Math.max(world.width / width, world.height / height) / grid.texel);
    const maxSide = Math.max(1, Math.ceil(Math.max(rect.width, rect.height) * scale));
    const { rect: asked, covers } = windowOver(opened.pyramid, rect, maxSide);
    const bitmap = await service.window(opened.handle, asked, maxSide);
    try {
      // The image's pixels to the world, and the world to the snapshot.
      const [origin, across, down] = [[0, 0], [1, 0], [0, 1]].map(([u, v]) => imageToWorld({ x: u!, y: v! }, size, placement)) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
      const by = 1 / grid.texel;
      context.save();
      context.setTransform((across.x - origin.x) * by, (across.y - origin.y) * by, (down.x - origin.x) * by, (down.y - origin.y) * by, (origin.x - left) * by, (origin.y - top) * by);
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, covers.x, covers.y, covers.width, covers.height);
      context.restore();
    } finally {
      bitmap.close();
    }
    return size;
  } finally {
    service.close(opened.handle);
  }
}

async function encoded(context: Context, type: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string }> {
  // A browser that cannot write the type writes a PNG instead, and says so.
  const blob = await context.canvas.convertToBlob({ type, quality: QUALITY });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type };
}

/**
 * The floors below cut to what the openings show of each: every other pixel of their maps stays with the GM. It is
 * drawn on the grid of the GM's own picture of them (`snapshotGrid`), so players see it as sharp as the GM does.
 */
async function drawBelow(app: App, { stack, floors, gridSize }: BelowPictureRequest): Promise<BelowPicture | null> {
  const grid = snapshotGrid(stack);
  if (grid === null) return null;
  const picture = canvasOf(grid.width, grid.height);
  for (const [at, floor] of floors.entries()) {
    const part = canvasOf(grid.width, grid.height);
    const map = await drawImage(app, part, floor.background, () => floor.placement, gridSize, grid);
    if (floor.roof !== null) await drawImage(app, part, floor.roof, (roof) => roofPlacement(floor.placement, map, roof), gridSize, grid);
    const mask = rasterOf(stack, (value) => [0, value === at + VIEWED + 1 ? 255 : 0]);
    part.globalCompositeOperation = 'destination-in';
    part.imageSmoothingEnabled = false;
    part.drawImage(mask.canvas, 0, 0, grid.width, grid.height);
    picture.drawImage(part.canvas, 0, 0);
  }
  const openings = await encoded(rasterOf(stack, (value) => [greyOf(value), 255]), 'image/png');
  return { openings: openings.bytes, picture: await encoded(picture, 'image/webp') };
}

/** The floors' maps read from the vault. */
export function vaultBelowPictures(app: App): BelowPictures {
  return {
    levelArt: (background, gridSize) => readLevelArt(app, background, gridSize),
    draw: async (request) => {
      try {
        return await drawBelow(app, request);
      } catch (error) {
        console.warn('[Atlas] What lies below the open parts of a level could not be drawn for players:', error);
        return null;
      }
    },
  };
}
