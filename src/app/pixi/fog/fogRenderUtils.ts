/**
 * Rendering functions for fog operations on Canvas 2D: what `FogCanvasCompositor` draws a stroke
 * under way with, what the blur of its edge reads around a part drawn anew, and the bounds of an
 * operation.
 */
import type { FogBounds, FogOperation, FogBrushStroke, FogLassoFill, FogRectangleFill } from '../../types/fogTypes';

import { Q_SCALE } from '../../types/shapeTypes';

export const FOG_COLOR = 'rgba(0, 0, 0, 1)';

/**
 * Covers `grow` canvas pixels on either side of the path just filled, as it was filled: the shape grows
 * by as much, with round corners, and its holes shrink by as much.
 */
export function growOutline(ctx: CanvasRenderingContext2D, grow: number): void {
  if (grow <= 0) return;
  ctx.save();
  ctx.lineWidth = 2 * grow;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle;
  ctx.stroke();
  ctx.restore();
}

/** What the blur of a fog edge reads to draw a part of the canvas anew (`FogCanvasCompositor.drawAround`). */
export interface BlurSource {
  /** The canvas pixels the blur reads, in the canvas' own coordinates; they may reach past the canvas. */
  readonly span: FogBounds;
  /** The part of `span` drawn from the fog: the map's pixels in it, or the map's pixel nearest to it. The rest repeats its outermost pixels. */
  readonly drawn: FogBounds;
}

/**
 * The part of `[start, start + length)` within `[from, from + size)`, or the one pixel of the latter
 * nearest to it where the two do not meet, as its start and length.
 */
function nearestSpan(start: number, length: number, from: number, size: number): [number, number] {
  const first = Math.min(Math.max(start, from), from + size - 1);
  const end = Math.max(Math.min(start + length, from + size), first + 1);
  return [first, end - first];
}

/** What the blur reads to draw `rect` of a canvas, `pad` pixels around it, where `map` holds the canvas pixels on the map. */
export function blurSource(rect: FogBounds, pad: number, map: FogBounds): BlurSource {
  const read = { x: rect.x - pad, y: rect.y - pad, width: rect.width + 2 * pad, height: rect.height + 2 * pad };
  const [x, width] = nearestSpan(read.x, read.width, map.x, map.width);
  const [y, height] = nearestSpan(read.y, read.height, map.y, map.height);
  const left = Math.min(read.x, x);
  const top = Math.min(read.y, y);
  const span = { x: left, y: top, width: Math.max(read.x + read.width, x + width) - left, height: Math.max(read.y + read.height, y + height) - top };
  return { span, drawn: { x, y, width, height } };
}

/** Repeats the outermost pixels of `area` of `ctx`'s canvas, which holds nothing around it, out to the canvas' edges. */
export function spreadEdges(ctx: CanvasRenderingContext2D, area: FogBounds): void {
  const { x, y, width, height } = area;
  const { width: fullWidth, height: fullHeight } = ctx.canvas;
  const right = x + width;
  const bottom = y + height;
  ctx.imageSmoothingEnabled = false;
  if (x > 0) ctx.drawImage(ctx.canvas, x, y, 1, height, 0, y, x, height);
  if (right < fullWidth) ctx.drawImage(ctx.canvas, right - 1, y, 1, height, right, y, fullWidth - right, height);
  // The rows above and below repeat what is drawn so far, the corners with them
  if (y > 0) ctx.drawImage(ctx.canvas, 0, y, fullWidth, 1, 0, 0, fullWidth, y);
  if (bottom < fullHeight) ctx.drawImage(ctx.canvas, 0, bottom - 1, fullWidth, 1, 0, bottom, fullWidth, fullHeight - bottom);
}

/**
 * Render a brush stroke as one stroked path with round caps and joins: the area
 * within the brush radius of the polyline, the shape `fogOperationShape` commits.
 * Stamping a disc per step instead left a lattice of half-covered pixels inside
 * dense strokes, since Canvas anti-aliases every overlapping contour edge.
 * `grow` canvas pixels widen it, or narrow it where negative.
 */
export function renderBrush(
  ctx: CanvasRenderingContext2D,
  op: FogBrushStroke,
  bounds: FogBounds,
  scale: number,
  offsetX: number,
  offsetY: number,
  grow = 0,
): void {
  const { points, brushRadius } = op;
  const radius = brushRadius * scale + grow;
  if (points.length === 0 || Math.round(brushRadius * Q_SCALE) === 0 || radius <= 0) return;

  const first = points[0]!;
  const fx = (first.x + offsetX - bounds.x) * scale;
  const fy = (first.y + offsetY - bounds.y) * scale;
  ctx.beginPath();
  // Canvas strokes no cap on a path of zero length, so a dab is its disc.
  if (points.every((p) => p.x === first.x && p.y === first.y)) {
    ctx.arc(fx, fy, radius, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(fx, fy);
  for (const p of points) ctx.lineTo((p.x + offsetX - bounds.x) * scale, (p.y + offsetY - bounds.y) * scale);
  ctx.lineWidth = 2 * radius;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

/** Render a filled lasso polygon, grown by `grow` canvas pixels; one that would shrink is not drawn. */
export function renderLasso(
  ctx: CanvasRenderingContext2D,
  op: FogLassoFill,
  bounds: FogBounds,
  scale: number,
  offsetX: number,
  offsetY: number,
  grow = 0,
): void {
  const { points } = op;
  if (points.length < 3 || grow < 0) return;

  ctx.beginPath();
  const p0 = points[0]!;
  ctx.moveTo(
    (p0.x + offsetX - bounds.x) * scale,
    (p0.y + offsetY - bounds.y) * scale
  );

  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    ctx.lineTo(
      (p.x + offsetX - bounds.x) * scale,
      (p.y + offsetY - bounds.y) * scale
    );
  }

  ctx.closePath();
  ctx.fill();
  growOutline(ctx, grow);
}

/** Render a filled rectangle, grown by `grow` canvas pixels on every side, or shrunk where negative. */
export function renderRectangle(
  ctx: CanvasRenderingContext2D,
  op: FogRectangleFill,
  bounds: FogBounds,
  scale: number,
  offsetX: number,
  offsetY: number,
  grow = 0,
): void {
  const sx = (op.x + offsetX - bounds.x) * scale;
  const sy = (op.y + offsetY - bounds.y) * scale;
  const sw = op.width * scale + 2 * grow;
  const sh = op.height * scale + 2 * grow;
  if (sw <= 0 || sh <= 0) return;
  if (grow > 0) {
    ctx.beginPath();
    ctx.rect(sx, sy, op.width * scale, op.height * scale);
    ctx.fill();
    growOutline(ctx, grow);
  } else {
    ctx.fillRect(sx - grow, sy - grow, sw, sh);
  }
}

/**
 * Dispatch to the correct renderer based on operation type. With `grow` canvas pixels, fog it adds
 * grows by as much and fog it takes away shrinks by as much: never less fog than without.
 */
export function renderOperation(
  ctx: CanvasRenderingContext2D,
  op: FogOperation,
  bounds: FogBounds,
  scale: number,
  offsetX: number,
  offsetY: number,
  grow = 0,
): void {
  const toward = op.isErasing ? -grow : grow;
  ctx.save();
  try {
    ctx.globalCompositeOperation = op.isErasing ? 'destination-out' : 'source-over';
    ctx.fillStyle = FOG_COLOR;
    ctx.strokeStyle = FOG_COLOR;
    switch (op.type) {
      case 'brush':
        renderBrush(ctx, op, bounds, scale, offsetX, offsetY, toward);
        break;
      case 'lasso':
        renderLasso(ctx, op, bounds, scale, offsetX, offsetY, toward);
        break;
      case 'rectangle':
        renderRectangle(ctx, op, bounds, scale, offsetX, offsetY, toward);
        break;
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Draws the shapes of one stroke (the cells of a drag). Its lassos and rectangles are one path,
 * filled once: filled one by one, Canvas anti-aliases every shape's edge by itself, and shapes
 * that meet show a seam between them. All hide or all reveal, as the first does. With `grow`
 * canvas pixels, as `renderOperation`: a path that reveals cannot shrink, and is not drawn.
 */
export function renderOperations(ctx: CanvasRenderingContext2D, ops: readonly FogOperation[], bounds: FogBounds, scale: number, grow = 0): void {
  const [first] = ops;
  if (!first) return;
  if (!first.isErasing || grow <= 0) fillShapes(ctx, ops, bounds, scale, first.isErasing ? 0 : grow);
  for (const op of ops) {
    if (op.type === 'brush') renderOperation(ctx, op, bounds, scale, op.offsetX ?? 0, op.offsetY ?? 0, grow);
  }
}

/** The lassos and rectangles of `ops` as one path, filled once and grown by `grow` canvas pixels, hiding or revealing as the first does. */
function fillShapes(ctx: CanvasRenderingContext2D, ops: readonly FogOperation[], bounds: FogBounds, scale: number, grow: number): void {
  ctx.save();
  try {
    ctx.globalCompositeOperation = ops[0]?.isErasing ? 'destination-out' : 'source-over';
    ctx.fillStyle = FOG_COLOR;
    ctx.beginPath();
    for (const op of ops) {
      const left = (op.offsetX ?? 0) - bounds.x;
      const top = (op.offsetY ?? 0) - bounds.y;
      if (op.type === 'rectangle') {
        ctx.rect((op.x + left) * scale, (op.y + top) * scale, op.width * scale, op.height * scale);
      } else if (op.type === 'lasso' && op.points.length >= 3) {
        op.points.forEach((point, index) => {
          if (index === 0) ctx.moveTo((point.x + left) * scale, (point.y + top) * scale);
          else ctx.lineTo((point.x + left) * scale, (point.y + top) * scale);
        });
        ctx.closePath();
      }
    }
    ctx.fill('nonzero');
    growOutline(ctx, grow);
  } finally {
    ctx.restore();
  }
}

/** Calculate the world-space bounding box of a single operation. */
export function calculateOperationBounds(op: FogOperation): FogBounds {
  const ox = op.offsetX ?? 0;
  const oy = op.offsetY ?? 0;

  switch (op.type) {
    case 'brush': {
      if (!op.points || op.points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of op.points) {
        minX = Math.min(minX, p.x - op.brushRadius);
        minY = Math.min(minY, p.y - op.brushRadius);
        maxX = Math.max(maxX, p.x + op.brushRadius);
        maxY = Math.max(maxY, p.y + op.brushRadius);
      }
      return {
        x: minX + ox,
        y: minY + oy,
        width: maxX - minX,
        height: maxY - minY,
      };
    }
    case 'lasso': {
      if (!op.points || op.points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of op.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      return {
        x: minX + ox,
        y: minY + oy,
        width: maxX - minX,
        height: maxY - minY,
      };
    }
    case 'rectangle': {
      // A negative size, which only a file edited by hand holds, runs from the corner the other way
      const x = (op.x ?? 0) + ox;
      const y = (op.y ?? 0) + oy;
      const width = op.width ?? 0;
      const height = op.height ?? 0;
      return { x: Math.min(x, x + width), y: Math.min(y, y + height), width: Math.abs(width), height: Math.abs(height) };
    }
    default: {
      // Unreachable for typed data; map files from a newer version may carry other types
      const unknownOp: { type?: unknown } = op;
      console.warn('[FogRenderUtils] Unknown fog operation type:', unknownOp.type);
      return { x: 0, y: 0, width: 0, height: 0 };
    }
  }
}
