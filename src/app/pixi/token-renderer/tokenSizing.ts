/**
 * Shared token sizing derived from the grid cell size.
 *
 * A size-1 token fills one cell minus a stroke inset on each side, where its ring is
 * drawn (unframed art covers the inset instead). On hex grids
 * the cell size is the flat-to-flat distance, so the same formula fits the
 * hex's inscribed circle. The stored multiplier n gives a diameter of (2n - 1)
 * cells; Small uses a smaller image in one cell, Tiny fits a quarter-cell.
 */

import type { Box } from '../../vision/polygonBounds';

const REFERENCE_CELL_SIZE = 70;
const REFERENCE_STROKE_WIDTH = 4;

/** Stroke inset in pixels, proportional to the grid size (4px at a 70px cell). */
export function computeTokenStrokeWidth(gridSize: number): number {
  return Math.max(1, Math.round((gridSize * REFERENCE_STROKE_WIDTH) / REFERENCE_CELL_SIZE));
}

/** Diameter in cells covered by a token of the given size multiplier. */
export function tokenDiameterInCells(sizeInCells: number): number {
  return 2 * sizeInCells - 1;
}

const CREATURE_SIZE_MULTIPLIERS: Record<string, number> = { tiny: 0.75, small: 0.875, medium: 1, large: 1.5, huge: 2, gargantuan: 2.5 };

/** Resize handles step through Tiny, Small, Medium, then whole-cell diameters up to 9×9. */
export function resizedTokenSize(initialSize: number, steps: number): number {
  if (steps === 0) return initialSize;
  const sizes = [0.75, 0.875, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const index = sizes.reduce((nearest, size, i) =>
    Math.abs(size - initialSize) < Math.abs(sizes[nearest]! - initialSize) ? i : nearest, 0);
  return sizes[Math.max(0, Math.min(sizes.length - 1, index + steps))]!;
}

/** Size multiplier for a creature size word from statblock data ("Large", "Huge or larger"); undefined when unknown. */
export function tokenSizeFromCreatureSize(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const word = value.trim().toLowerCase().split(/\s+/)[0] ?? '';
  return CREATURE_SIZE_MULTIPLIERS[word];
}

/**
 * Size multiplier a statblock's size gives: the field its template means as the size first (`meanings.size`,
 * as the statblock's `FieldMeanings` name it), then `size`.
 */
export function tokenSizeFromStatblock(fields: Readonly<Record<string, unknown>>, meanings: Readonly<{ size?: string | undefined }>): number | undefined {
  const meant = meanings.size === undefined ? undefined : tokenSizeFromCreatureSize(fields[meanings.size]);
  return meant ?? tokenSizeFromCreatureSize(fields.size);
}

/** Token sprite diameter in pixels for a token covering `sizeInCells` cells. */
export function computeTokenPixelSize(gridSize: number, sizeInCells: number): number {
  const strokeWidth = computeTokenStrokeWidth(gridSize);
  return (gridSize - 2 * strokeWidth) * tokenDiameterInCells(sizeInCells);
}

/** Where a token's art lies, in world pixels: the box around its disc, and the disc's radius. */
export interface TokenBounds {
  box: Box;
  radius: number;
}

/** The bounds of a token of `size` cells (a medium one without) centred on (`x`, `y`), on a grid of `gridSize` px cells. */
export function tokenBounds({ x, y, size }: { x: number; y: number; size?: number | undefined }, gridSize: number): TokenBounds {
  const radius = computeTokenPixelSize(gridSize, size || 1) / 2;
  return { box: { minX: x - radius, minY: y - radius, maxX: x + radius, maxY: y + radius }, radius };
}

/** Sprite diameter the token UI is designed for: a medium token on a 70px grid. */
const TOKEN_UI_REFERENCE_SIZE = computeTokenPixelSize(REFERENCE_CELL_SIZE, 1);

/**
 * Scale of a token's UI (resource bars, nameplate, condition markers, +/- buttons,
 * resize and rotation handles) for a sprite `spriteSize` pixels wide. The UI lives in
 * world space and keeps its proportions to the token, so it zooms with the map and
 * never hides a small token or shrinks to nothing on a large one.
 */
export function tokenUIScale(spriteSize: number): number {
  return spriteSize / TOKEN_UI_REFERENCE_SIZE;
}

/** Diameter of a resize or rotate handle in its own units; `tokenHandlePlace` says how large it is drawn. */
export const RESIZE_HANDLE_SIZE = 16;
/** How far from its middle a mouse takes a handle: past its disc, to 24 screen pixels across and more. */
export const RESIZE_HANDLE_REACH = 11;
/** A handle's diameter on screen, in pixels: never too small to take, never a plate over the art. */
const HANDLE_ON_SCREEN = { least: 18, most: 26 } as const;

/** From the middle of a ring of the usual size in to its token's edge, in UI units. */
const RING_INSET = 2;

/** A token's size on screen, in pixels, from which on its handles leave its art, and by which they have left it. */
const SMALL_TOKEN = { from: 60, to: 50 } as const;

/** How large a handle of a token `spriteSize` wide is drawn at viewport `zoom`, and how far from the token's middle it stands. */
export interface TokenHandlePlace {
  scale: number;
  radius: number;
}

/**
 * A handle grows with its token between two sizes on screen, its middle on the token's edge, or on its
 * ring where that is set larger: there it lies on the ring and not on a neighbour in the next cell.
 */
export function tokenHandlePlace(spriteSize: number, ringRadius: number, zoom: number): TokenHandlePlace {
  const own = tokenUIScale(spriteSize);
  const onScreen = (pixels: number): number => pixels / RESIZE_HANDLE_SIZE / zoom;
  const scale = Math.min(Math.max(own, onScreen(HANDLE_ON_SCREEN.least)), onScreen(HANDLE_ON_SCREEN.most));
  const half = (RESIZE_HANDLE_SIZE / 2) * scale;
  const outward = Math.max(spriteSize / 2, ringRadius - RING_INSET * own);
  // On a small token it stands wholly outside; in between it is on its way there
  const small = Math.min(1, Math.max(0, (SMALL_TOKEN.from - spriteSize * zoom) / (SMALL_TOKEN.from - SMALL_TOKEN.to)));
  const outside = spriteSize / 2 + half + 2 / zoom;
  return { scale, radius: outward + Math.max(0, outside - outward) * small };
}

/** The label of a resize or rotate handle in its token's group, by which the selection highlight finds it. */
export const TOKEN_HANDLE_LABEL = 'tokenHandle';

/** Height of the nameplate, which lies on the token's bottom edge, in UI units. */
export const NAMEPLATE_HEIGHT = 16;
/** How far it reaches up over the token's art. */
export const NAMEPLATE_COVER = 8;

/** The face of text on the map's own UI: the one Obsidian's default theme writes its interface in. */
export const CANVAS_FONT = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", Roboto, Inter, Arial, sans-serif';

/**
 * How a nameplate writes, in UI units: drawn at `fontSize` and scaled by `textScale` (11 units
 * tall), `padding` from the badge's ends. 
 */
export const NAMEPLATE_TEXT = {
  fontFamily: CANVAS_FONT,
  fontSize: 24,
  fontWeight: '600',
  textScale: 11 / 24,
  alpha: 0.9,
  padding: 6,
} as const;

/**
 * Text is drawn at scale 0.333 and the viewport zooms to at most 5x, so a resolution of 3 keeps
 * glyphs crisp on HiDPI screens for a medium token without rasterising every nameplate at eight
 * times its size. Larger grids scale the UI up, so its text resolution grows with it.
 */
export const TOKEN_TEXT_RESOLUTION = 3;
const MAX_TOKEN_TEXT_RESOLUTION = 12;

/** Resolution of token UI text at UI scale `uiScale`. */
export function tokenTextResolution(uiScale: number): number {
  return Math.min(TOKEN_TEXT_RESOLUTION * Math.max(1, uiScale), MAX_TOKEN_TEXT_RESOLUTION);
}

/**
 * Scale of a token's bars, nameplate and condition markers while it is not selected or
 * is being dragged: a medium token's on a `gridSize` grid, whatever the token's size,
 * so the bars of huge tokens do not cover the map around them.
 */
export function restingTokenUIScale(gridSize: number): number {
  return tokenUIScale(computeTokenPixelSize(gridSize, 1));
}

/** Screen pixels per UI unit of a selected token's bars, whatever the zoom or token size. */
export const SELECTED_TOKEN_UI_SCREEN_SCALE = 2.25;

/** Screen pixels per UI unit of a hovered token's bars, where the map shows them smaller: their numbers can be read. */
const READING_TOKEN_UI_SCREEN_SCALE = 1.9;

/** World scale of a hovered token's bars at viewport `zoom`. */
export function readingTokenUIScale(restingScale: number, zoom: number): number {
  return Math.max(restingScale, READING_TOKEN_UI_SCREEN_SCALE / zoom);
}

/**
 * World scale of a selected token's bars at viewport `zoom`: a constant size on screen,
 * like map pins, so they are easy to read and click at any zoom, but never smaller than
 * the resting size (when zoomed far in).
 */
export function selectedTokenUIScale(restingScale: number, zoom: number): number {
  return Math.max(restingScale, SELECTED_TOKEN_UI_SCREEN_SCALE / zoom);
}

/** On a token this small on screen, in pixels, the selected UI is a size smaller: it must not dwarf what it belongs to. */
const SMALL_ON_SCREEN = { token: 44, scale: 1.95 } as const;

/** World scale of the HUD of the selected token, `spriteSize` wide, at viewport `zoom`. */
export function selectedHudScale(restingScale: number, spriteSize: number, zoom: number): number {
  return spriteSize * zoom < SMALL_ON_SCREEN.token ? Math.max(restingScale, SMALL_ON_SCREEN.scale / zoom) : selectedTokenUIScale(restingScale, zoom);
}

/**
 * Resolution of a selected token's text while it has its constant size on screen: painted at twice
 * the pixels it is shown with, so that its first mipmap is the text at just that size.
 */
export function selectedTextResolution(pixelRatio: number): number {
  return 2 * SELECTED_TOKEN_UI_SCREEN_SCALE * pixelRatio / 3;
}
