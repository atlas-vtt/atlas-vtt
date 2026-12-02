import type { Application } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { DEFAULT_LIGHTING_QUALITY, type LightingQualitySource } from '../../lighting/lightingQuality';
import { requestRender } from '../RenderScheduler';
import { LiquidLayer, type LiquidLayerDeps } from './LiquidLayer';
import type { Box } from '../../vision/polygonBounds';
import { cameraBox, grownBox, viewSees, type ShownView } from '../utils/shownView';
import type { LiquidDetail } from './liquidShader';
import type { ViewState } from '../../types/viewState';

/** The view rect, in world units. */
interface WorldRect { left: number; top: number; right: number; bottom: number }

/** What the player window shows of a view it shows live: the world it frames and its screen points to a world pixel. */
export interface PlayersView {
  view: WorldRect;
  scale: number;
}

/** Below this many screen points a cell, a surface's motion is held: its finest detail has faded and the rest barely moves. */
const STILL_BELOW_CELL_PX = 10;
/** Below this many screen points a cell, a surface moves at half its rate: its finest layers have faded out (`near`). */
const HALF_RATE_BELOW_CELL_PX = 40;

/** The GM's view grows by half its size on every side: the player window frames at least the GM's view and often a little more around it. */
const GM_VIEW_MARGIN = { share: 0.5 };

/** What is seen of a view's map: the GM's `camera` (grown, `GM_VIEW_MARGIN`) and just what the player window frames. */
export function seenView(camera: Box | null, players: PlayersView | null): ShownView {
  const frame = players?.view;
  return { camera: camera && grownBox(camera, GM_VIEW_MARGIN), players: frame ? { minX: frame.left, minY: frame.top, maxX: frame.right, maxY: frame.bottom } : null };
}

/**
 * Frames a second liquids move at: the quality's (`LightingQuality.liquidFps`), half of it where a
 * cell is drawn smaller than `HALF_RATE_BELOW_CELL_PX` points, none where smaller than `STILL_BELOW_CELL_PX`.
 */
export function liquidFps(qualityFps: number, cellPx: number): number {
  if (!(cellPx >= STILL_BELOW_CELL_PX)) return 0;
  return cellPx < HALF_RATE_BELOW_CELL_PX ? qualityFps / 2 : qualityFps;
}

/**
 * Frames a second liquids move at for whoever sees them closest: the GM at `scale` points to a
 * world pixel, or the player window (`players`) where it shows the cells larger. Asked on every
 * tick, so the players' frame is worked out only where the GM's zoom slows the liquids.
 */
export function seenLiquidFps(qualityFps: number, cell: number, scale: number, players: () => PlayersView | null): number {
  const own = liquidFps(qualityFps, cell * scale);
  if (own >= qualityFps) return own;
  const shown = players();
  return shown ? Math.max(own, liquidFps(qualityFps, cell * shown.scale)) : own;
}

/**
 * How much of their material liquids draw at a quality (`LiquidDetail`), told by the frames a second
 * it gives them (`LightingQuality.liquidFps`: 30 / 15 / 10 at high / balanced / saver), never by zoom.
 */
export function liquidDetail(qualityFps: number): LiquidDetail {
  return qualityFps >= 30 ? 2 : qualityFps >= 15 ? 1 : 0;
}

/** What moves on a view's map by the liquids' rules reads of the view: its frame clock, what is seen of it, and how often and how finely it may move. */
export type ViewPlayback = Pick<LiquidLayerDeps, 'ticker' | 'requestRender' | 'inView' | 'drawable'> & Required<Pick<LiquidLayerDeps, 'fps' | 'detail'>>;

/**
 * How what moves on a view's map is played: as often as `quality` lets it, while the view or the
 * player window it shows live (`players`) sees it: players framed elsewhere, or closer than the
 * GM's zoom, see it move as the GM's view would there. The liquids and the effects of measured
 * areas are both played by it.
 */
export function viewPlayback(app: Application, viewport: Viewport, store: { getState(): Pick<ViewState, 'grid'> }, quality?: LightingQualitySource, players: () => PlayersView | null = () => null): ViewPlayback {
  const qualityFps = (): number => (quality?.current() ?? DEFAULT_LIGHTING_QUALITY).liquidFps;
  // Working the players' frame out reads the window and the TV's settings: once a tick, for every surface
  let shown: { at: number; view: PlayersView | null } | null = null;
  const playersNow = (): PlayersView | null => {
    if (shown?.at !== app.ticker.lastTime) shown = { at: app.ticker.lastTime, view: players() };
    return shown.view;
  };
  return {
    ticker: app.ticker,
    requestRender: () => requestRender(app),
    inView: (box) => viewSees(seenView(cameraBox(viewport), playersNow()), box),
    fps: () => seenLiquidFps(qualityFps(), store.getState().grid?.size ?? 0, viewport.scale.x, playersNow),
    detail: () => liquidDetail(qualityFps()),
    drawable: app.renderer.name === 'webgl',
  };
}

/** The liquid surfaces of a view's scene, moving on its stage (`viewPlayback`). */
export function createViewLiquids(app: Application, viewport: Viewport, store: LiquidLayerDeps['store'], quality?: LightingQualitySource, players: () => PlayersView | null = () => null): LiquidLayer {
  return new LiquidLayer({ store, ...viewPlayback(app, viewport, store, quality, players) });
}
