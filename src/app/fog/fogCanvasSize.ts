/**
 * How large a fog canvas is: the device's budget, the renderer's largest texture, and the scale of
 * the fog drawn on it within both.
 */
import { fogEdgeBlur, MAX_FOG_EDGE_WIDTH } from './fogEdge';
import type { FogBounds } from '../types/fogTypes';

/** The longest side and the most pixels a fog canvas may have. */
export interface FogCanvasLimits {
  readonly side: number;
  readonly pixels: number;
}

export const UNLIMITED_FOG_CANVAS: FogCanvasLimits = { side: Infinity, pixels: Infinity };

/** What a device's budget lets a fog canvas be (`DeviceBudgets`). */
export interface FogCanvasBudget {
  readonly fogCanvasSide: number;
  readonly fogCanvasPixels: number;
}

/** No budget: the map's size and the renderer's largest texture decide alone. */
export const NO_FOG_BUDGET: FogCanvasBudget = { fogCanvasSide: Infinity, fogCanvasPixels: Infinity };

/**
 * Chromium antialiases an outline differently with where the canvas it is drawn on ends or is clipped:
 * by tens of levels at that edge, less further in, and under ten from 30 pixels on. A part of the fog
 * drawn anew is drawn with this much room around it, of which only the part is kept.
 */
export const RASTER_ROOM = 32;

/** The room a part drawn anew takes on each side, in canvas pixels, for a blur of `blur` of them: a blur's reach ends within three of its radii. */
export function fogRasterRoom(blur: number): number {
  return (blur > 0 ? Math.ceil(blur * 3) : 0) + RASTER_ROOM;
}

/**
 * The longest side a canvas of the fog drawn at `wanted` texels per world pixel or fewer may have where
 * a texture holds `textureSide` at most: with the room the widest edge's blurred copy takes on either
 * side of it (`FogCanvasCompositor.drawAround`), which is a canvas Chromium keeps on the GPU too.
 */
export function fogCanvasSideWithin(textureSide: number, wanted: number): number {
  return textureSide - 2 * fogRasterRoom(fogEdgeBlur(MAX_FOG_EDGE_WIDTH) * wanted);
}

/**
 * The limits of a fog canvas drawn at `wanted` or fewer texels per world pixel on a device of `budget`,
 * whose renderer holds textures of `textureSide` at most; null where the renderer cannot say (its context
 * is lost), and draws nothing meanwhile.
 */
export function fogCanvasLimits(budget: FogCanvasBudget, textureSide: number | null, wanted: number): FogCanvasLimits {
  const withinTexture = textureSide === null ? Infinity : fogCanvasSideWithin(textureSide, wanted);
  return { side: Math.min(budget.fogCanvasSide, withinTexture), pixels: budget.fogCanvasPixels };
}

export function sameFogCanvasLimits(a: FogCanvasLimits, b: FogCanvasLimits): boolean {
  return a.side === b.side && a.pixels === b.pixels;
}

/**
 * The fog canvas' texels per world pixel: `wanted`, or fewer where the canvas would be longer than
 * `maxSide` or hold more than `maxPixels`, its sides rounded. A web view on a tablet draws nothing on a
 * canvas above a size of its own and says nothing (`canvasLimit.ts`), which would show the players the
 * whole map, and a texture longer than the GPU's largest is not uploaded at all.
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
