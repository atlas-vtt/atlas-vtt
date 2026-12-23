import { Ticker, type Application, type Container } from 'pixi.js';
import type { App } from 'obsidian';
import type { Viewport } from 'pixi-viewport';
import { mapImageSourceFor } from '../../MapLoader';
import { everyLevelObjects } from '../../levels/levelObjects';
import { MISSING_ASSET_SIZE } from '../../services/AssetValidationService';
import type { LevelArt } from '../../levels/artRaster';
import { MosaicCanvas } from '../mosaicCanvas/MosaicCanvas';
import { viewTesseraBudget } from '../mosaicCanvas/viewTesseraBudget';
import { MosaicCanvasService } from '../mosaicCanvas/MosaicCanvasService';
import type { MosaicCanvasViewport } from '../mosaicCanvas/mosaicCanvasTypes';
import type { PixelRect } from '../mosaicCanvas/pyramid';
import type { MapStretch } from '../../grid/mapStretch';
import { requestRender } from '../RenderScheduler';
import type { TokenArt } from './levels/BelowTokens';
import type { FogCover } from '../../vision/throughSight';
import { BelowLayout } from './levels/belowLayout';
import type { BelowMapImage } from './levels/BelowLevel';
import type { BelowLevelsHost, BelowLiquids } from './levels/LevelsBelow';
import { LiquidLayer, type LiquidLayerDeps } from '../liquids/LiquidLayer';
import type { RoofHost, RoofImageRead } from './levels/Roof';
import type { Point } from '../../types/visionTypes';
import { deviceProfile } from '../../platform/deviceProfile';

type LiquidStore = LiquidLayerDeps['store'];
type LiquidsState = ReturnType<LiquidStore['getState']>;

export interface BelowLevelsHostDeps {
  obsApp: App;
  app: Application;
  viewport: Viewport;
  /** The view's store, whose liquids the levels below draw on their own level. */
  store: LiquidStore;
  /** The committed fog of the level the view shows. */
  viewedFog: () => FogCover;
  /** Whether the roof of the level the view shows covers a point in the players' picture. */
  viewedRoof: () => ((point: Point) => boolean) | null;
  /** Puts the openings' eraser into the view's stage, between its grid and its tokens. */
  placeEraser: (eraser: Container) => void;
  /** Whether the view draws its own map another way than the scene places it now (a preview). */
  previewing: () => boolean;
  /** The view's token art (`TextureCache`). */
  art: TokenArt;
}

/**
 * The view's camera for a map image of a level below: it reads where the view looks, so its tesserae
 * follow the view's, and keeps the world size it sets to itself, which is the view's own image's.
 */
function viewCamera(viewport: Viewport): MosaicCanvasViewport {
  return {
    get left(): number { return viewport.left; },
    get top(): number { return viewport.top; },
    get worldScreenWidth(): number { return viewport.worldScreenWidth; },
    get worldScreenHeight(): number { return viewport.worldScreenHeight; },
    get scale(): { x: number } { return viewport.scale; },
    worldWidth: 0,
    worldHeight: 0,
  };
}

/** `image` as a level below reads it: backgrounds are loaded from the vault. A video map shows its poster, as a picture of the scene does. */
function belowMapImage(obsApp: App, image: MosaicCanvas): BelowMapImage {
  return {
    layer: image.layer,
    get worldRect(): PixelRect | null { return image.worldRect; },
    get imageSize(): { width: number; height: number } | null { return image.imageSize; },
    get mapStretch(): MapStretch { return image.mapStretch; },
    load: (background, gridSize, stretch) => image.load(mapImageSourceFor(obsApp, background, gridSize), stretch),
    setStretch: (stretch) => image.setStretch(stretch),
    drawFor: (view) => image.drawFor(view),
    addDemandRegion: (view) => image.addDemandRegion(view),
    destroy: () => image.destroy(),
  };
}

/** A map without an image: no pixel of it holds art. */
const CLEAR = { width: 1, height: 1, opaque: new Uint8Array(1) };

/**
 * A level's map as the level stack reads it, of the image a `MosaicCanvas` shows for `background`: a
 * level without one holds no art; a missing or unreadable image shows the placeholder, whose
 * transparency is not known, which holds art everywhere.
 */
export async function readLevelArt(obsApp: App, background: string | null, gridSize: number | undefined): Promise<LevelArt> {
  const source = mapImageSourceFor(obsApp, background, gridSize);
  if (source.kind === 'none') return { width: source.width, height: source.height, alpha: CLEAR };
  const placeholder = { width: MISSING_ASSET_SIZE, height: MISSING_ASSET_SIZE, alpha: null };
  if (source.kind === 'placeholder') return placeholder;
  try {
    return await MosaicCanvasService.forApp(obsApp).levelArt(source.file);
  } catch (error) {
    console.warn(`[Atlas] The transparent parts of ${source.file.path} could not be read:`, error);
    return placeholder;
  }
}

/**
 * A map image drawn through the view's camera, never changing the view's own (the view's roof);
 * through `camera` instead where given (a level below's map or roof, drawn into its snapshot),
 * whose tesserae appear at once: a fade would draw the snapshot anew on every frame of it.
 */
function createViewMapImage(obsApp: App, app: Application, viewport: Viewport, camera?: MosaicCanvasViewport): BelowMapImage {
  return belowMapImage(obsApp, new MosaicCanvas({
    service: MosaicCanvasService.forApp(obsApp),
    viewport: camera ?? viewCamera(viewport),
    ticker: Ticker.shared,
    renderer: app.renderer,
    requestRender: () => requestRender(app),
    budget: viewTesseraBudget(app.renderer, 'aside'),
    levelPixelRatio: deviceProfile().budgets.mapLevelPixelRatio,
    ...(camera && { drawAtOnce: () => true }),
  }));
}

/** The liquids of `level`, held still (a level below shows them in its snapshot, which never moves). */
function createLevelLiquids(app: Application, store: LiquidStore, level: string, changed: () => void): BelowLiquids {
  const onLevel = (state: LiquidsState): LiquidsState => ({ objects: everyLevelObjects(state), levels: state.levels, grid: state.grid, viewedLevel: level });
  const layer = new LiquidLayer({
    store: { getState: () => onLevel(store.getState()), subscribe: (listener) => store.subscribe((state) => listener(onLevel(state))) },
    ticker: app.ticker,
    requestRender: changed,
    inView: () => false,
    drawable: app.renderer.name === 'webgl',
    fps: () => 0,
  });
  return { container: layer.container, destroy: () => layer.destroy() };
}

/** A roof image's size and pieces (`roofPieces`), read in the tessera worker; rejects where it is no image of the vault. */
async function readRoofImage(obsApp: App, path: string): Promise<RoofImageRead> {
  const source = mapImageSourceFor(obsApp, path, undefined);
  if (source.kind !== 'file' && source.kind !== 'video') throw new Error(`No image at ${path}`);
  return MosaicCanvasService.forApp(obsApp).roofPieces(source.file);
}

/** What a map view gives its roofs: map images through its camera, and the pieces of a roof image. */
export function createRoofHost(obsApp: App, app: Application, viewport: Viewport): RoofHost {
  return {
    createMapImage: (camera) => createViewMapImage(obsApp, app, viewport, camera),
    readRoof: (path) => readRoofImage(obsApp, path),
  };
}

/** What a map view gives the levels below it: map images through their snapshots' cameras, token art, liquids, the levels' maps, its fog and a place for the eraser. */
export function createBelowLevelsHost({ obsApp, app, viewport, store, viewedFog, viewedRoof, placeEraser, previewing, art }: BelowLevelsHostDeps): BelowLevelsHost {
  return {
    ...createRoofHost(obsApp, app, viewport),
    art,
    layOut: (changed) => new BelowLayout((background, gridSize) => readLevelArt(obsApp, background, gridSize), changed),
    createLiquids: (level, changed) => createLevelLiquids(app, store, level, changed),
    viewedFog,
    viewedRoof,
    placeEraser,
    previewing,
    fogCanvasBudget: deviceProfile().budgets,
  };
}
