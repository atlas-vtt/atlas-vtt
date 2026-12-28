import '../setup/obsidianDom';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setWorldMapGate, type WorldMapAnswer, type WorldMapLevel } from '../../src/app/online/gm/book/worldMapGate';
import { coveredWhole, floorFog, veilOf, type VeiledScene } from '../../src/app/online/gm/book/worldMapVeil';
import { tesseraDatabaseName } from '../../src/app/pixi/mosaicCanvas/indexedDbTesseraBackend';
import { TesseraDecoderClient } from '../../src/app/pixi/mosaicCanvas/TesseraDecoderClient';
import { NO_STRETCH } from '../../src/app/grid/mapStretch';
import { FogCanvasCompositor } from '../../src/app/pixi/fog/FogCanvasCompositor';
import { campaignMapPicture } from '../../src/app/services/campaignMapPicture';
import { fogRectangle } from '../helpers/fogOperations';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** The campaign's map as the player window's curtain shows it: read by the real tessera worker, under the fog players see. */

const WORLD = 'atlas-vtt/assets/World.png';
const COAST = 'atlas-vtt/assets/Coast.png';
const FOG_ART = 'atlas-vtt/assets/Parchment.png';
const CLEAR_FOG_ART = 'atlas-vtt/assets/Clear.png';
const SIZE = { width: 800, height: 400 };

async function painted(left: string, right: string): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(SIZE.width, SIZE.height);
  const context = canvas.getContext('2d')!;
  context.fillStyle = left;
  context.fillRect(0, 0, SIZE.width / 2, SIZE.height);
  context.fillStyle = right;
  context.fillRect(SIZE.width / 2, 0, SIZE.width / 2, SIZE.height);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

const { app } = createInMemoryApp({ files: { [WORLD]: 'world', [COAST]: 'coast', [FOG_ART]: 'fog', [CLEAR_FOG_ART]: 'clear' } });
(app as unknown as { appId: string }).appId = `campaign-map-${Date.now()}`;
const bytes: Record<string, Promise<ArrayBuffer>> = {
  [WORLD]: painted('#ff0000', '#00ff00'), [COAST]: painted('#0000ff', '#0000ff'), [FOG_ART]: painted('#ffff00', '#ffff00'),
  [CLEAR_FOG_ART]: painted('transparent', 'transparent'),
};
app.vault.readBinary = async (file): Promise<ArrayBuffer> => (await bytes[file.path]!).slice(0);

afterEach(() => {
  vi.restoreAllMocks();
  setWorldMapGate(null);
});
afterAll(() => {
  TesseraDecoderClient.release(app);
  indexedDB.deleteDatabase(tesseraDatabaseName(app.appId));
});

const level = (changes: Partial<WorldMapLevel> = {}): WorldMapLevel => ({ key: 'world', title: 'World', image: WORLD, stretch: NO_STRETCH, entrances: [], ...changes });
const played = (answer: WorldMapAnswer): void => setWorldMapGate({ worldMap: async () => answer, onChange: () => () => undefined });
const tree = (...levels: WorldMapLevel[]): WorldMapAnswer => ({ root: 'world', levels, fogEdge: { style: 'soft', width: 0 } });

/** Fog over the left quarter of the map's world, `state` more of the scene file. */
function fogged(state: Record<string, unknown> = {}, sight?: 'all'): WorldMapLevel['veil'] {
  const scene: VeiledScene = { state: { objects: { fog: { paint: fogRectangle({ width: SIZE.width / 4, height: SIZE.height }) } }, ...state }, levels: undefined };
  return veilOf(scene, null, floorFog(scene, null), {}, sight);
}

const at = (canvas: HTMLCanvasElement | null, x: number, y = 0.5): number[] => {
  const { data } = canvas!.getContext('2d')!.getImageData(Math.floor(canvas!.width * x), Math.floor(canvas!.height * y), 1, 1);
  return [...data].slice(0, 3);
};
const [RED, GREEN, BLUE, YELLOW, BLACK] = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 0, 0]];

describe('the campaign map on the curtain', () => {
  it('is the whole map, no larger than asked', async () => {
    played(tree(level()));
    const picture = await campaignMapPicture(app, 400);
    expect([picture!.width, picture!.height]).toEqual([400, 200]);
    expect([at(picture, 0.25), at(picture, 0.75)]).toEqual([RED, GREEN]);
  });

  it('is the first of several in the GM\'s order', async () => {
    played({ root: 'world', worlds: ['coast', 'world'], levels: [level(), level({ key: 'coast', image: COAST })] });
    expect(at(await campaignMapPicture(app, 400), 0.75)).toEqual(BLUE);
  });

  it('lies as its scene stretches it, with the fog of its world over it', async () => {
    played(tree(level({ stretch: { x: 1.5, y: 1 }, veil: fogged() })));
    const picture = await campaignMapPicture(app, 600);
    expect([picture!.width, picture!.height]).toEqual([600, 200]);
    // The fog ends at 200 of the world's 1200, where the image's half lies at 600
    expect([0.02, 0.15, 0.2, 0.48, 0.52].map((x) => at(picture, x))).toEqual([BLACK, BLACK, RED, RED, GREEN]);
  });

  it('shows the picture the GM gave the fog, and never the map under it', async () => {
    played(tree(level({ veil: fogged({ fogLook: { picture: FOG_ART, fit: 'stretch' } }) })));
    const picture = await campaignMapPicture(app, 800);
    expect([0.05, 0.2, 0.3, 0.75].map((x) => at(picture, x))).toEqual([YELLOW, YELLOW, RED, GREEN]);
  });

  it('keeps the fog black where its picture is gone', async () => {
    played(tree(level({ veil: fogged({ fogLook: { picture: 'Gone.png', fit: 'stretch' } }) })));
    expect(at(await campaignMapPicture(app, 800), 0.1)).toEqual(BLACK);
  });

  it('stays black when the entire fitted image is under fog, even with a soft edge and artwork', async () => {
    const stretch = { ...NO_STRETCH, offset: { x: 200, y: 100 } };
    const veil = fogged({
      objects: { fog: { paint: fogRectangle({ x: 200, y: 100, ...SIZE }) } },
      fogLook: { picture: FOG_ART, fit: 'stretch' },
    });
    played({ root: 'world', levels: [level({ stretch, veil })], fogEdge: { style: 'soft', width: 60 } });
    expect(await campaignMapPicture(app, 1000)).toBeNull();
  });

  it('keeps fog that ends at the rim of a fitted image whole there, however soft its edge', async () => {
    const stretch = { ...NO_STRETCH, offset: { x: 200, y: 100 } };
    const veil = fogged({ objects: { fog: { paint: fogRectangle({ x: 200, y: 100, width: SIZE.width / 2, height: SIZE.height }) } } });
    played({ root: 'world', levels: [level({ stretch, veil })], fogEdge: { style: 'soft', width: 60 } });
    const picture = await campaignMapPicture(app, 400);
    // The empty ground beside the image is none of the picture
    expect([picture!.width, picture!.height]).toEqual([400, 200]);
    expect([0.003, 0.2, 0.9].map((x) => at(picture, x))).toEqual([BLACK, BLACK, GREEN]);
  });

  it('is as sharp as its image on a floor that shows it smaller', async () => {
    played(tree(level({ stretch: { x: 0.25, y: 0.25 } })));
    const picture = await campaignMapPicture(app, 400);
    expect([picture!.width, picture!.height]).toEqual([400, 200]);
  });

  it('shows none of the map through clear parts of the fog\'s picture, nor on a map turned level', async () => {
    played(tree(level({ veil: fogged({ fogLook: { picture: CLEAR_FOG_ART, fit: 'stretch' } }) })));
    const clear = await campaignMapPicture(app, 800);
    played(tree(level({ stretch: { x: 1, y: 1, rotation: 5 }, veil: fogged() })));
    const turned = await campaignMapPicture(app, 800);
    expect([clear, turned].map((picture) => [at(picture, 0.1), at(picture, 0.75)])).toEqual([[BLACK, GREEN], [BLACK, GREEN]]);
  });

  it('is the same picture while nothing it shows changed, and another once its fog did', async () => {
    played(tree(level()));
    const open = await campaignMapPicture(app, 800);
    played(tree(level({ title: 'Renamed' })));
    expect(await campaignMapPicture(app, 800, open)).toBe(open);
    played(tree(level({ veil: fogged() })));
    const covered = await campaignMapPicture(app, 800, open);
    expect([at(open, 0.1), at(covered, 0.1)]).toEqual([RED, BLACK]);
  });

  it('discards the picture if the fog canvas loses its pixels', async () => {
    played(tree(level({ veil: fogged() })));
    const composite = FogCanvasCompositor.prototype.composite;
    vi.spyOn(FogCanvasCompositor.prototype, 'composite').mockImplementationOnce(function (this: FogCanvasCompositor, ops) {
      const drawn = composite.call(this, ops);
      const canvas = this.getCanvas();
      canvas.width = canvas.width;
      vi.spyOn(canvas.getContext('2d')!, 'isContextLost').mockReturnValue(true);
      return drawn;
    });
    expect(await campaignMapPicture(app, 800)).toBeNull();
  });

  it('releases the map bitmap even when the canvas cannot draw it', async () => {
    played(tree(level()));
    let bitmap: ImageBitmap | undefined;
    vi.spyOn(CanvasRenderingContext2D.prototype, 'drawImage').mockImplementationOnce((source) => {
      if (source instanceof ImageBitmap) bitmap = source;
      throw new Error('draw failed');
    });
    await expect(campaignMapPicture(app, 800)).rejects.toThrow('draw failed');
    expect(bitmap?.width).toBe(0);
  });

  it('is none without a campaign, without a map to show, and where players may not see it as it is drawn', async () => {
    const veil = fogged()!;
    const lit = { lighting: { enabled: true, ambient: 0.2 } };
    const answers: WorldMapAnswer[] = [null, 'no-image', tree(level({ image: 'Gone.png' })), tree(level({ veil: coveredWhole(veil) })), tree(level({ veil: fogged(lit, 'all') }))];
    for (const answer of answers) {
      played(answer);
      expect(await campaignMapPicture(app, 400)).toBeNull();
    }
  });
});
