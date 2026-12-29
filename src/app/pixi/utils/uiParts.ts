import { Matrix, type Graphics } from 'pixi.js';
import { canvasSurfaceColors, type SurfaceState } from './canvasBadgeColors';
import { squareCorners } from './squareCorners';
import { capsulePart, ringPart, type UIPart } from './uiPartTextures';

/** A box in the units of what it is drawn in. */
export interface PartBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Width of the hairline around token UI, in UI units: a selected token's is about a pixel on screen. */
export const UI_HAIRLINE = 0.5;

/**
 * Draws a raised capsule filling `box` in the look of Atlas' toolbars: the theme's face, its hairline,
 * a soft shadow beneath. A disc is a box as wide as it is high; `disc` keeps it round while the GM
 * wants square corners, as round buttons stay round.
 */
export function drawRaised(g: Graphics, box: PartBox, { state = 'rest', disc = false, hairline = UI_HAIRLINE, corner = box.height / 2 }: { state?: SurfaceState; disc?: boolean; hairline?: number; corner?: number } = {}): void {
  const paint = { ...canvasSurfaceColors(state), hairline: hairline / (2 * corner) };
  drawPart(g, capsulePart(disc || !squareCorners(), paint), box, corner, { from: 0, to: box.width }, { color: 0xffffff, alpha: 1 }, paint.face);
}

/**
 * Draws a flat capsule filling `box`, or only the piece of it from `from` to `to` units of its
 * width: its caps keep their curve however little is seen of them.
 */
export function drawFlat(g: Graphics, box: PartBox, color: number, { alpha = 1, from = 0, to = box.width, disc = false }: { alpha?: number; from?: number; to?: number; disc?: boolean } = {}): void {
  drawPart(g, capsulePart(disc || !squareCorners(), null), box, box.height / 2, { from, to }, { color, alpha }, color);
}

/** The square box around a disc of `radius` about the origin. */
export function discBox(radius: number): PartBox {
  return { x: -radius, y: -radius, width: 2 * radius, height: 2 * radius };
}

/** Draws a disc of `radius` about the origin, in the look of `drawRaised`. */
export function drawRaisedDisc(g: Graphics, radius: number, state: SurfaceState = 'rest', hairline = UI_HAIRLINE): void {
  drawRaised(g, discBox(radius), { state, disc: true, hairline });
}

const TURN = Math.PI * 2;

/** Draws the part of a ring (outer `radius`, `width` wide, about the origin) from angle `from` on, `share` of the whole turn. */
export function drawRing(g: Graphics, radius: number, width: number, color: number, from = 0, share = 1, alpha = 1): void {
  if (share <= 0) return;
  const part = ringPart(width / (2 * radius));
  if (!part) {
    // No canvas to paint on: a plain stroke
    const middle = radius - width / 2;
    if (share >= 1) g.circle(0, 0, middle);
    else g.moveTo(Math.cos(from) * middle, Math.sin(from) * middle).arc(0, 0, middle, from, from + TURN * share);
    g.stroke({ width, color, alpha, cap: 'butt' });
    return;
  }
  // The ring's edges are painted, so the shape only has to hold them: a box, or a wedge that reaches past them
  const scale = (2 * radius) / part.scale;
  const reach = radius + part.margin * scale;
  if (share >= 1) g.rect(-reach, -reach, 2 * reach, 2 * reach);
  else g.poly(wedge(from, TURN * share, reach));
  g.fill({ texture: part.texture, color, alpha, textureSpace: 'global', matrix: new Matrix(scale, 0, 0, scale, -reach, -reach) });
}

/** A wedge about the origin whose straight pieces lie outside the circle of `radius`. */
function wedge(from: number, sweep: number, radius: number): number[] {
  const steps = Math.max(1, Math.ceil(sweep / (TURN / 8)));
  const outer = radius / Math.cos(sweep / steps / 2);
  const points = [0, 0];
  for (let i = 0; i <= steps; i++) {
    const angle = from + (sweep * i) / steps;
    points.push(Math.cos(angle) * outer, Math.sin(angle) * outer);
  }
  return points;
}

/** One stretch of a part along an axis: where it lies, and how the texture is laid under it. */
interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly scale: number;
  readonly origin: number;
}

/** The stretches of `part` over `length` from `start`: its ends at their own shape, the middle drawn out, none of it outside `seen`. */
function stretches(part: UIPart, start: number, length: number, corner: number, seen: { from: number; to: number }): Stretch[] {
  const scale = corner / part.cap;
  const margin = part.margin * scale;
  const middleScale = (length - 2 * corner) / part.middle;
  const right = start + length - corner;
  // An end that is seen keeps what lies around it
  const first = seen.from <= 0 ? start - margin : start + seen.from;
  const last = seen.to >= length ? start + length + margin : start + seen.to;
  return [
    { from: start - margin, to: start + corner, scale, origin: start - margin },
    { from: start + corner, to: right, scale: middleScale, origin: start + corner - (part.margin + part.cap) * middleScale },
    { from: right, to: start + length + margin, scale, origin: right - (part.margin + part.cap + part.middle) * scale },
  ].map((piece) => ({ ...piece, from: Math.max(piece.from, first), to: Math.min(piece.to, last) })).filter(({ from, to }) => to - from > 1e-6);
}

/** Lays `part` over `box`, its corners `corner` round; `seen` is what is seen of its width. */
function drawPart(g: Graphics, part: UIPart | null, box: PartBox, corner: number, seen: { from: number; to: number }, tint: { color: number; alpha: number }, plain: number): void {
  if (seen.to <= seen.from) return;
  if (!part) {
    g.rect(box.x + seen.from, box.y, seen.to - seen.from, box.height).fill({ color: plain, alpha: tint.alpha });
    return;
  }
  const rows = stretches(part, box.y, box.height, corner, { from: 0, to: box.height });
  for (const column of stretches(part, box.x, box.width, corner, seen)) {
    for (const row of rows) {
      g.rect(column.from, row.from, column.to - column.from, row.to - row.from)
        .fill({ texture: part.texture, color: tint.color, alpha: tint.alpha, textureSpace: 'global', matrix: new Matrix(column.scale, 0, 0, row.scale, column.origin, row.origin) });
    }
  }
}
