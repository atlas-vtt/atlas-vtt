import '../setup/obsidianDom';
import { TFile, type App } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_STRETCH } from '../../src/app/grid/mapStretch';
import { stackGrid, type LevelStack } from '../../src/app/levels/levelStack';
import { vaultBelowPictures } from '../../src/app/online/gm/below/belowPictureFile';
import { MosaicCanvasService } from '../../src/app/pixi/mosaicCanvas/MosaicCanvasService';
import { pyramidOf, rectAtLevel, windowLevel, type PixelRect } from '../../src/app/pixi/mosaicCanvas/pyramid';

/** The picture of the floors below, drawn from maps whose tiles are read as the pyramid's server reads them. */
const WORLD = 4096;
/** Where the maps change colour, in the world. */
const [ACROSS, DOWN] = [2050, 1030];

/** A map `side` pixels a side over the whole world: red left of `ACROSS`, `other` right of it, black under `DOWN`. */
function map(side: number, other: string): OffscreenCanvas {
  const canvas = new OffscreenCanvas(side, side);
  const context = canvas.getContext('2d')!;
  context.scale(side / WORLD, side / WORLD);
  for (const [colour, x, y] of [['#ff0000', 0, 0], [other, ACROSS, 0], ['#000000', 0, DOWN]] as const) {
    context.fillStyle = colour;
    context.fillRect(x, y, WORLD, WORLD);
  }
  return canvas;
}

function serve(maps: Readonly<Record<string, OffscreenCanvas>>): void {
  const opened: OffscreenCanvas[] = [];
  const service = {
    open: (file: { path: string }) => {
      const image = maps[file.path]!;
      return Promise.resolve({ handle: opened.push(image) - 1, pyramid: pyramidOf(image.width, image.height) });
    },
    window: (handle: number, rect: PixelRect, maxSide: number) => {
      const image = opened[handle]!;
      const level = windowLevel(pyramidOf(image.width, image.height), rect, maxSide);
      const part = rectAtLevel(level, rect);
      const factor = 2 ** level.index;
      return createImageBitmap(image, part.x * factor, part.y * factor, part.width * factor, part.height * factor, { resizeWidth: part.width, resizeHeight: part.height });
    },
    close: () => undefined,
  };
  vi.spyOn(MosaicCanvasService, 'forApp').mockReturnValue(service as unknown as MosaicCanvasService);
}

/** A stack open everywhere in `box` (world pixels) to the floor below. */
function opened(x: number, y: number, side: number): LevelStack {
  const grid = stackGrid({ width: WORLD, height: WORLD });
  const texels = (world: number): number => Math.round(world / grid.texel);
  const box = { x: texels(x), y: texels(y), columns: texels(side), rows: texels(side) };
  return { grid, levels: ['up', 'down'], box, cells: new Uint8Array(box.columns * box.rows).fill(1) };
}

/** A vault that holds a file at every path. */
const APP = { vault: { getAbstractFileByPath: (path: string) => new (TFile as unknown as new (path: string) => TFile)(path) } } as unknown as App;

/** The picture of `stack` over the map `map` (and `roof`): the colour at a place of the world. */
async function drawn(stack: LevelStack, roof: string | null = null): Promise<(x: number, y: number) => readonly number[]> {
  const picture = await vaultBelowPictures(APP).draw({ stack, gridSize: 70, floors: [{ background: 'map', roof, placement: NO_STRETCH }] });
  const image = await createImageBitmap(new Blob([picture!.picture.bytes]));
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
  context.drawImage(image, 0, 0);
  const { box, grid } = stack;
  const by = image.width / (box!.columns * grid.texel);
  return (x, y) => [...context.getImageData(Math.floor((x - box!.x * grid.texel) * by), Math.floor((y - box!.y * grid.texel) * by), 1, 1).data];
}

afterEach(() => void vi.restoreAllMocks());

describe('the picture of the floor below', () => {
  it('shows a map read at a coarser level where the map lies', async () => {
    serve({ map: map(WORLD, '#00ff00') });
    // More of the map than a picture has pixels: two of the map's to one
    const at = await drawn(opened(90, 90, 3900));
    const isRed = ([r, g]: readonly number[]): boolean => r! > 200 && g! < 60;
    const isGreen = ([r, g]: readonly number[]): boolean => g! > 200 && r! < 60;
    expect(isRed(at(ACROSS - 7, 500))).toBe(true);
    expect(isGreen(at(ACROSS + 7, 500))).toBe(true);
    expect(at(500, DOWN - 7)[0]).toBeGreaterThan(200);
    expect(at(500, DOWN + 7)[0]).toBeLessThan(60);
  });

  it('lays a roof of another resolution over the same world as its map', async () => {
    serve({ map: map(WORLD, '#00ff00'), roof: map(WORLD / 4, '#0000ff') });
    const at = await drawn(opened(1900, 900, 400), 'roof');
    expect(at(1960, 960)[0]).toBeGreaterThan(200);
    expect(at(2200, 960)[2]).toBeGreaterThan(200);
    expect(at(1960, 1200)[0]).toBeLessThan(60);
  });
});
