// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Menu, TFile, type TAbstractFile } from 'obsidian';
import { AssetService, type MapAsset } from '../../src/app/services/AssetService';
import { ImageDisplayService } from '../../src/app/services/ImageDisplayService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
const optimize = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: vi.fn(), cropTokenImage: vi.fn(), optimizeUpload: optimize }));
const prebuild = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/pixi/mosaicCanvas/prebuildMosaicCanvas', () => ({ prebuildMosaicCanvasAt: prebuild }));

const IMAGES = ['Maps/Cave.png', 'Maps/Keep.jpg', 'Maps/Note.md'];

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  prebuild.mockReset();
  optimize.mockReset();
  optimize.mockImplementation(async (file: File) => ({ image: new Blob([`map:${file.type}`]), thumbnail: new Blob(['thumb']), preview: null }));
});

type Handler = (menu: Menu, files: TAbstractFile | TAbstractFile[]) => void;

async function setup(images: readonly string[] = IMAGES, size = 1): Promise<{ app: ReturnType<typeof createInMemoryApp>['app']; files: Map<string, string>; open: ReturnType<typeof vi.fn>; maps: () => Promise<MapAsset[]>; rightClick: (event: 'file-menu' | 'files-menu', paths: string[]) => Menu }> {
  const { app, files } = createInMemoryApp({ files: Object.fromEntries(images.map((path) => [path, `original ${path}`])) });
  const handlers = new Map<string, Handler>();
  app.workspace.on = vi.fn((name: string, handler: Handler) => { handlers.set(name, handler); return {}; }) as never;
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const open = vi.fn();
  new ImageDisplayService(app, { open }).registerContextMenu();
  return {
    app, files, open,
    maps: () => assets.getAssets(undefined, 'map'),
    rightClick: (event, paths) => {
      const menu = new Menu();
      const clicked = paths.map((path) => Object.assign(app.vault.getAbstractFileByPath(path) as TFile, { stat: { size, ctime: 0, mtime: 0 } }));
      handlers.get(event)!(menu, event === 'file-menu' ? clicked[0]! : clicked);
      return menu;
    },
  };
}

type Entry = { title: string; handler: ((event: MouseEvent) => unknown) | null };
const entries = (menu: Menu): Entry[] => (menu as unknown as { items: Entry[] }).items;
const press = (menu: Menu, title: string): void => { entries(menu).find((entry) => entry.title === title)!.handler!(new MouseEvent('click')); };

describe('the file explorer\'s menu for images', () => {
  it('makes a library map of the image: a converted copy, named without the file ending, shown in the asset manager', async () => {
    const { files, open, maps, rightClick } = await setup();
    press(rightClick('file-menu', ['Maps/Cave.png']), 'Create Atlas map from image');
    await vi.waitFor(() => expect(open).toHaveBeenCalled());

    const [map, ...others] = await maps();
    expect(others).toEqual([]);
    expect(map?.name).toBe('Cave');
    expect(map?.mapFilePath).toMatch(/^atlas-vtt\/assets\//);
    expect([files.get(map!.mapFilePath), files.get(map!.thumbnailPath!), files.get('Maps/Cave.png')]).toEqual(['map:image/png', 'thumb', 'original Maps/Cave.png']);
    expect(prebuild).toHaveBeenCalledWith(expect.anything(), map!.mapFilePath);
    expect(open).toHaveBeenCalledExactlyOnceWith('maps', { ids: [map!.id] });
  });

  it('makes one map of each image selected, leaving the other files out', async () => {
    const { open, maps, rightClick } = await setup();
    press(rightClick('files-menu', IMAGES), 'Create 2 Atlas maps from images');
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    const made = await maps();
    expect(made.map((map) => map.name).sort()).toEqual(['Cave', 'Keep']);
    expect(open.mock.calls[0]![1].ids.slice().sort()).toEqual(made.map((map) => map.id).sort());
  });

  it('shows the maps it made where another image could not be read, and opens nothing where none was made', async () => {
    const { open, maps, rightClick } = await setup();
    optimize.mockImplementation(async (file: File) => {
      if (file.name === 'Cave.png') throw new Error('broken');
      return { image: new Blob(['map']), thumbnail: null, preview: null };
    });
    press(rightClick('files-menu', IMAGES), 'Create 2 Atlas maps from images');
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect((await maps()).map((map) => map.name)).toEqual(['Keep']);
    press(rightClick('file-menu', ['Maps/Cave.png']), 'Create Atlas map from image');
    await vi.waitFor(() => expect(optimize).toHaveBeenCalledTimes(3));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('goes on past an image that cannot be read, and holds no more bytes at one time than a save does', async () => {
    const images = Array.from({ length: 9 }, (_, at) => `Maps/M${at}.png`);
    const { app, open, maps, rightClick } = await setup(images, 30 * 1024 * 1024);
    const read = app.vault.readBinary.bind(app.vault);
    const waiting: number[] = [];
    let held = 0;
    app.vault.readBinary = vi.fn(async (file: TFile) => {
      if (!images.includes(file.path)) return read(file);
      waiting.push(held += 1);
      if (file.path === 'Maps/M4.png') { held -= 1; throw new Error('gone'); }
      return read(file);
    });
    optimize.mockImplementation(async () => { held -= 1; return { image: new Blob(['map']), thumbnail: new Blob(['thumb']), preview: null }; });
    press(rightClick('files-menu', images), 'Create 9 Atlas maps from images');
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect((await maps()).map((map) => map.name).sort()).toEqual(['M0', 'M1', 'M2', 'M3', 'M5', 'M6', 'M7', 'M8']);
    expect(Math.max(...waiting)).toBe(2);
  });

  it('offers nothing for files that are no image', async () => {
    const { rightClick } = await setup();
    expect([entries(rightClick('file-menu', ['Maps/Note.md'])), entries(rightClick('files-menu', ['Maps/Note.md']))]).toEqual([[], []]);
  });
});
