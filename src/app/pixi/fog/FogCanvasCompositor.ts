/** Draws cached committed coverage and a separate temporary stroke on Canvas 2D. */
import { getDomHost } from '../../host/dom';
import type { FogBounds, FogOperation } from '../../types/fogTypes';
import { FogCoverageCache } from '../../fog/FogCoverageCache';
import { validateFogOperation } from '../../fog/fogOperationShape';
import { coverCanvas } from '../utils/coverCanvas';
import { drawFogCoverage } from './drawFogCoverage';
import { drawWithSpreadEdges, FOG_COLOR, renderOperation, renderOperations } from './fogRenderUtils';
import { fogEdgeBlur } from '../../fog/fogEdge';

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
   * The fog spread past the map for the blur, as large as the whole fog: kept while a stroke is under
   * way, as a composite runs on every brush move then, and let go of at rest.
   */
  private spread: HTMLCanvasElement | null = null;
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
    const coverage = this.coverageCache.get(ops, this.mapKey());
    if (!coverage) return this.coverCanvas();
    try {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.globalCompositeOperation = 'source-over';
      this.ctx.globalAlpha = 1;
      this.ctx.fillStyle = FOG_COLOR;
      drawFogCoverage(this.ctx, coverage.shape, this.bounds, this.scale, this.growth());
      if (preview) this.drawPreview('kind' in preview ? [preview] : preview);
      this.fadeEdges();
      return true;
    } catch {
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

  private drawPreview(strokes: readonly FogOperation[]): void {
    for (const stroke of strokes) validateFogOperation(stroke);
    const [only] = strokes;
    if (only && strokes.length === 1) renderOperation(this.ctx, only, this.bounds, this.scale, only.offsetX ?? 0, only.offsetY ?? 0, this.growth());
    else renderOperations(this.ctx, strokes, this.bounds, this.scale, this.growth());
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
   * Blurs the finished fog once, which fades its edges and erased holes alike. The map's own edge is
   * no edge of the fog: fog painted up to it would fade into the nothing beyond and show the rim of
   * the map to the players, so what lies at the map's edge is spread past it first. Beyond the map
   * the fog therefore repeats its edge, whatever was painted there.
   */
  private fadeEdges(): void {
    const blur = fogEdgeBlur(this.edgeWidth) * this.scale;
    if (blur <= 0) return;
    // A blur's reach ends within three of its radii
    const pad = Math.ceil(blur * 3);
    const width = this.canvas.width + 2 * pad;
    const height = this.canvas.height + 2 * pad;
    // After the GPU process died each canvas comes back on its own: one still lost would draw nothing
    // and leave the fog cleared, so the fog is drawn through a new one.
    if (this.spread?.getContext('2d')?.isContextLost()) this.spread = null;
    const spread = this.spread ??= getDomHost().createCanvas(undefined, { width, height });
    if (spread.width !== width) spread.width = width;
    if (spread.height !== height) spread.height = height;
    const spreadCtx = spread.getContext('2d');
    if (!spreadCtx) throw new Error('Failed to get 2D context for the fog edge');
    spreadCtx.clearRect(0, 0, width, height);
    drawWithSpreadEdges(spreadCtx, this.canvas, this.mapOnCanvas(), pad);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.filter = `blur(${blur}px)`;
    try {
      this.ctx.drawImage(spread, -pad, -pad);
    } finally {
      // Whatever draws next must be whole: the cover of a failed composite above all
      this.ctx.filter = 'none';
    }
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

  private coverCanvas(): false {
    coverCanvas(this.canvas, this.ctx, FOG_COLOR);
    return false;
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
