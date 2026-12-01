/** Draws cached committed coverage and a separate temporary stroke on Canvas 2D. */
import { getDomHost } from '../../host/dom';
import type { FogBounds, FogOperation } from '../../types/fogTypes';
import { Q_SCALE, type QShape } from '../../types/shapeTypes';
import { FogCoverageCache } from '../../fog/FogCoverageCache';
import { validateFogOperation } from '../../fog/fogOperationShape';
import { inflateShape } from '../../lighting/polygonClip';
import { coverCanvas } from '../utils/coverCanvas';
import { drawFogCoverage } from './drawFogCoverage';
import type { PixelRect } from '../utils/RectCanvasSource';
import { blurSource, FOG_COLOR, renderOperation, renderOperations, spreadEdges } from './fogRenderUtils';
import { fogEdgeBlur } from '../../fog/fogEdge';

/** What a composite changed on the canvas: `changed`, the fog drawn there, or the whole canvas covered (`drawn` false). */
export interface FogRedraw {
  readonly changed: PixelRect;
  readonly drawn: boolean;
}

/**
 * The fog canvas' texels per world pixel: `wanted`, or fewer where the canvas would be longer than
 * `maxSide` or hold more than `maxPixels`, its sides rounded. A web view on a tablet draws nothing on a
 * canvas above a size of its own and says nothing (`canvasLimit.ts`), which would show the players the
 * whole map.
 */
export function fogCanvasScale(bounds: Pick<FogBounds, 'width' | 'height'>, wanted: number, maxSide: number, maxPixels = Infinity): number {
  const { width, height } = bounds;
  const longest = Math.max(width, height);
  const bySide = longest * wanted > maxSide ? maxSide / longest : wanted;
  if (width * height * wanted * wanted <= maxPixels) return bySide;
  // Whole pixels at most as many as fit along each side: their product stays within the budget once rounded
  const fit = Math.sqrt(maxPixels / (width * height));
  return Math.min(bySide, Math.floor(width * fit) / width, Math.floor(height * fit) / height);
}

/**
 * How far one pixel of a fog canvas reaches into the picture drawn from it, in its own pixels: half its
 * diagonal, within which an outline leaves it partly covered, and the sampling between it and its
 * neighbours, a whole pixel along either axis.
 */
const TEXEL_REACH = 1.5 * Math.SQRT2;

/**
 * How far fog drawn at `scale`, coarser than `wanted`, grows past its outline, in its canvas' pixels: as
 * far as its coarse pixels let the map show partly inside the fog, and as far as the fine ones would have
 * shown fog outside it. No pixel of the map then shows more than at `wanted`; open ground shrinks by as much.
 */
export function fogCoverGrowth(scale: number, wanted: number): number {
  return scale < wanted ? TEXEL_REACH * (1 + scale / wanted) : 0;
}

/**
 * `world` pixels of growth in eighths of a pixel, rounded up, and with the most a grown shape's round
 * corners fall short of a circle (`inflateShape`'s arc tolerance).
 */
function growthQ(world: number): number {
  if (world <= 0) return 0;
  const exact = Math.ceil(world * Q_SCALE);
  return exact + Math.max(1, Math.ceil(exact / 1000));
}

/**
 * Chromium antialiases an outline differently with where the canvas it is drawn on ends or is clipped:
 * by tens of levels at that edge, less further in, and under ten from 30 pixels on. A part of the fog
 * drawn anew is drawn with this much room around it, of which only the part is kept.
 */
const RASTER_ROOM = 32;

function clipTo(ctx: CanvasRenderingContext2D, { x, y, width, height }: PixelRect): void {
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
}

export class FogCanvasCompositor {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bounds: FogBounds;
  private scale: number;
  /** How far the edge fades to either side, in world pixels; 0 keeps it hard. */
  private edgeWidth = 0;
  /** Where the map lies in the world, whose own edge is no edge of the fog; null spreads from the canvas' edges. */
  private mapArea: () => FogBounds | null = () => null;
  /**
   * The fog of a part drawn anew, unblurred and spread past the map for the blur: kept while a stroke
   * is under way, as a composite runs on every brush move then, and let go of at rest.
   */
  private spread: HTMLCanvasElement | null = null;
  /** The committed coverage last drawn, grown as this canvas needs (`grownShape`). */
  private grown: { readonly from: QShape; readonly by: number; readonly shape: QShape } | null = null;
  constructor(
    bounds: FogBounds,
    private readonly wantedScale = 0.5,
    private readonly coverageCache = new FogCoverageCache(),
    private readonly mapKey: () => string | null = () => null,
    /** The canvas' longest side on this device (`DeviceBudgets.fogCanvasSide`). */
    private readonly maxSide = Infinity,
    /** The canvas' pixels on this device (`DeviceBudgets.fogCanvasPixels`). */
    private readonly maxPixels = Infinity,
  ) {
    this.bounds = bounds;
    this.scale = fogCanvasScale(bounds, wantedScale, maxSide, maxPixels);
    this.canvas = getDomHost().createCanvas(undefined, {
      width: Math.max(1, Math.round(bounds.width * this.scale)),
      height: Math.max(1, Math.round(bounds.height * this.scale)),
    });

    const ctx = this.canvas.getContext('2d', { willReadFrequently: false, alpha: true });
    if (!ctx) throw new Error('Failed to get 2D context for fog compositor');
    this.ctx = ctx;
  }

  // ── Public API ──────────────────────────────────────────────────────

  /**
   * Draws the fog of `ops`, and on it `preview`: a stroke under way, or the shapes of one where it
   * takes several. Returns false after covering the canvas when geometry or drawing fails.
   */
  composite(ops: Readonly<Record<string, FogOperation>>, preview?: FogOperation | readonly FogOperation[]): boolean {
    return this.compositeIn({ x: 0, y: 0, width: this.canvas.width, height: this.canvas.height }, ops, preview).drawn;
  }

  /**
   * Draws `rect` of the canvas anew as `composite` draws the whole, and leaves every other pixel as it
   * is: the canvas changes only where the redraw says, or wholly where it is covered.
   */
  compositeIn(rect: PixelRect, ops: Readonly<Record<string, FogOperation>>, preview?: FogOperation | readonly FogOperation[]): FogRedraw {
    const coverage = this.coverageCache.get(ops, this.mapKey());
    if (!coverage) return this.coverCanvas();
    try {
      const strokes = preview && ('kind' in preview ? [preview] : preview);
      for (const stroke of strokes ?? []) validateFogOperation(stroke);
      const shape = this.grownShape(coverage.shape);
      const draw = (ctx: CanvasRenderingContext2D): void => {
        ctx.fillStyle = FOG_COLOR;
        drawFogCoverage(ctx, shape, this.bounds, this.scale);
        if (strokes) this.drawPreview(ctx, strokes);
      };
      const blur = fogEdgeBlur(this.edgeWidth) * this.scale;
      this.ctx.save();
      clipTo(this.ctx, rect);
      this.ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
      // The whole of a hard-edged fog is drawn where it is shown, without a canvas of the fog's size more
      if (blur <= 0 && rect.width === this.canvas.width && rect.height === this.canvas.height) draw(this.ctx);
      else this.drawAround(rect, blur, draw);
      this.ctx.restore();
      return { changed: rect, drawn: true };
    } catch {
      this.releaseSpread();
      return this.coverCanvas();
    } finally {
      if (!preview) this.releaseSpread();
    }
  }

  private releaseSpread(): void {
    if (!this.spread) return;
    // Its pixels go now, not when the element is collected
    this.spread.width = 1;
    this.spread.height = 1;
    this.spread = null;
  }

  private drawPreview(ctx: CanvasRenderingContext2D, strokes: readonly FogOperation[]): void {
    const [only] = strokes;
    if (only && strokes.length === 1) renderOperation(ctx, only, this.bounds, this.scale, only.offsetX ?? 0, only.offsetY ?? 0, this.growth());
    else renderOperations(ctx, strokes, this.bounds, this.scale, this.growth());
  }

  /**
   * The committed coverage grown by as much as a canvas coarser than asked for needs (`fogCoverGrowth`),
   * as a shape: a stroke round its outline overlaps itself wherever a hole is narrower than the growth,
   * and Chromium's antialiasing leaves fog partly open there, and differently with every other change.
   */
  private grownShape(shape: QShape): QShape {
    const by = growthQ(this.getGrowth());
    if (by === 0) return shape;
    if (this.grown?.from !== shape || this.grown.by !== by) this.grown = { from: shape, by, shape: inflateShape(shape, by) };
    return this.grown.shape;
  }

  /** How far the fog grows past its outline, in canvas pixels: as far as a canvas coarser than asked for blurs it. */
  private growth(): number {
    return fogCoverGrowth(this.scale, this.wantedScale);
  }

  /** How far the fog grows past its outline, in world pixels (`fogCoverGrowth`); 0 at the scale asked for. */
  getGrowth(): number {
    return this.growth() / this.scale;
  }

  /** Fades the edge over `worldPx` map pixels from the next composite on; 0 keeps it hard. */
  setEdgeWidth(worldPx: number, mapArea: () => FogBounds | null = () => null): void {
    this.edgeWidth = worldPx;
    this.mapArea = mapArea;
    if (worldPx <= 0) this.releaseSpread();
  }

  /**
   * Draws the fog `draw` draws into `rect` of the canvas, from a canvas of its own that holds it with
   * room around (`RASTER_ROOM`), blurred by `blur` pixels where the fog has an edge, which fades its
   * edges and erased holes alike. The map's own edge is no edge of the fog: fog painted up to it would
   * fade into the nothing beyond and show the rim of the map to the players, so what lies at the map's
   * edge is spread past it before the blur. Beyond the map a blurred fog therefore repeats its edge,
   * whatever was painted there.
   */
  private drawAround(rect: PixelRect, blur: number, draw: (ctx: CanvasRenderingContext2D) => void): void {
    // A blur's reach ends within three of its radii
    const room = (blur > 0 ? Math.ceil(blur * 3) : 0) + RASTER_ROOM;
    const around = { x: rect.x - room, y: rect.y - room, width: rect.width + 2 * room, height: rect.height + 2 * room };
    const { span, drawn } = blur > 0 ? blurSource(rect, room, this.mapOnCanvas()) : { span: around, drawn: around };
    // After the GPU process died each canvas comes back on its own: one still lost would draw nothing
    // and leave the fog cleared, so the fog is drawn through a new one.
    if (this.spread?.getContext('2d')?.isContextLost()) this.spread = null;
    const spread = this.spread ??= getDomHost().createCanvas(undefined, { width: span.width, height: span.height });
    if (spread.width !== span.width) spread.width = span.width;
    if (spread.height !== span.height) spread.height = span.height;
    const spreadCtx = spread.getContext('2d');
    if (!spreadCtx) throw new Error('Failed to get 2D context for the fog edge');
    spreadCtx.clearRect(0, 0, span.width, span.height);
    spreadCtx.save();
    spreadCtx.translate(-span.x, -span.y);
    clipTo(spreadCtx, drawn);
    draw(spreadCtx);
    spreadCtx.restore();
    if (blur > 0) {
      spreadEdges(spreadCtx, { x: drawn.x - span.x, y: drawn.y - span.y, width: drawn.width, height: drawn.height });
      this.ctx.filter = `blur(${blur}px)`;
    }
    this.ctx.drawImage(spread, span.x, span.y);
  }

  /**
   * The whole canvas pixels that lie on the map, rounded inward: a column the map's edge cuts holds
   * fog painted up to that edge only in part, and repeated it would show the map through it.
   */
  private mapOnCanvas(): FogBounds {
    const { width, height } = this.canvas;
    const map = this.mapArea();
    if (map) {
      const left = Math.max(0, Math.ceil((map.x - this.bounds.x) * this.scale));
      const top = Math.max(0, Math.ceil((map.y - this.bounds.y) * this.scale));
      const right = Math.min(width, Math.floor((map.x + map.width - this.bounds.x) * this.scale));
      const bottom = Math.min(height, Math.floor((map.y + map.height - this.bounds.y) * this.scale));
      if (right > left && bottom > top) return { x: left, y: top, width: right - left, height: bottom - top };
    }
    return { x: 0, y: 0, width, height };
  }

  /** Map changes discard undo/redo observations as well as the current geometry. */
  reset(): void {
    this.coverageCache.reset();
    this.clearCanvas();
  }

  /** Clear old pixels without discarding geometry another consumer already read. */
  clearCanvas(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private coverCanvas(): FogRedraw {
    coverCanvas(this.canvas, this.ctx, FOG_COLOR);
    return { changed: { x: 0, y: 0, width: this.canvas.width, height: this.canvas.height }, drawn: false };
  }

  /** Recreate canvas when map/bounds change. */
  updateBounds(bounds: FogBounds): void {
    this.bounds = bounds;
    this.scale = fogCanvasScale(bounds, this.wantedScale, this.maxSide, this.maxPixels);
    this.canvas.width = Math.max(1, Math.round(bounds.width * this.scale));
    this.canvas.height = Math.max(1, Math.round(bounds.height * this.scale));
  }

  /** The underlying HTMLCanvasElement for PIXI texture creation. */
  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  getBounds(): FogBounds {
    return this.bounds;
  }

  /** The canvas' texels per world pixel, for the bounds it has now. */
  getScale(): number {
    return this.scale;
  }

  destroy(): void {
    this.reset();
    this.releaseSpread();
    this.canvas.width = 1;
    this.canvas.height = 1;
  }
}
