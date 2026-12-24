import { Matrix, type Graphics } from 'pixi.js';
import { canvasSurfaceColors } from './canvasBadgeColors';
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
export function drawRaised(g: Graphics, box: PartBox, { emphasised = false, disc = false, hairline = UI_HAIRLINE }: { emphasised?: boolean; disc?: boolean; hairline?: number } = {}): void {
  const paint = { ...canvasSurfaceColors(emphasised), hairline: hairline / box.height };
  drawPart(g, capsulePart(disc || !squareCorners(), paint), box, box.width, { color: 0xffffff, alpha: 1 }, paint.face);
}

/**
 * Draws a flat capsule filling `box`. Of its width only the first `shown` units are seen: the cap
 * keeps its curve however little that is.
 */
export function drawFlat(g: Graphics, box: PartBox, color: number, { alpha = 1, shown = box.width, disc = false }: { alpha?: number; shown?: number; disc?: boolean } = {}): void {
  drawPart(g, capsulePart(disc || !squareCorners(), null), box, shown, { color, alpha }, color);
}

/** The square box around a disc of `radius` about the origin. */
export function discBox(radius: number): PartBox {
  return { x: -radius, y: -radius, width: 2 * radius, height: 2 * radius };
}

/** Draws a disc of `radius` about the origin, in the look of `drawRaised`. */
export function drawRaisedDisc(g: Graphics, radius: number, emphasised = false, hairline = UI_HAIRLINE): void {
  drawRaised(g, discBox(radius), { emphasised, disc: true, hairline });
}

const TURN = Math.PI * 2;

/** Draws the part of a ring (outer `radius`, `width` wide, about the origin) from angle `from` on, `share` of the whole turn. */
export function drawRing(g: Graphics, radius: number, width: number, color: number, from = 0, share = 1): void {
  if (share <= 0) return;
  const part = ringPart(width / (2 * radius));
  if (!part) {
    // No canvas to paint on: a plain stroke
    const middle = radius - width / 2;
    if (share >= 1) g.circle(0, 0, middle);
    else g.moveTo(Math.cos(from) * middle, Math.sin(from) * middle).arc(0, 0, middle, from, from + TURN * share);
    g.stroke({ width, color, cap: 'butt' });
    return;
  }
  // The ring's edges are painted, so the shape only has to hold them: a box, or a wedge that reaches past them
  const scale = (2 * radius) / part.scale;
  const reach = radius + part.margin * scale;
  if (share >= 1) g.rect(-reach, -reach, 2 * reach, 2 * reach);
  else g.poly(wedge(from, TURN * share, reach));
  g.fill({ texture: part.texture, color, textureSpace: 'global', matrix: new Matrix(scale, 0, 0, scale, -reach, -reach) });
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

/** Lays `part` over `box` in three pieces, its caps at their own shape and the middle stretched, cut off after `shown` units. */
function drawPart(g: Graphics, part: UIPart | null, box: PartBox, shown: number, tint: { color: number; alpha: number }, plain: number): void {
  if (shown <= 0) return;
  if (!part) {
    g.rect(box.x, box.y, shown, box.height).fill({ color: plain, alpha: tint.alpha });
    return;
  }
  const scale = box.height / part.scale;
  const margin = part.margin * scale;
  const cap = part.cap * scale;
  const top = box.y - margin;
  // A cut capsule ends at the cut; a whole one keeps what lies around it
  const end = shown >= box.width ? box.x + box.width + margin : box.x + shown;
  const middleWidth = box.width - 2 * cap;
  const middleScale = middleWidth / part.middle;
  const right = box.x + box.width - cap;
  const pieces = [
    { from: box.x - margin, to: box.x + cap, scaleX: scale, origin: box.x - margin },
    { from: box.x + cap, to: right, scaleX: middleScale, origin: box.x + cap - (part.margin + part.cap) * middleScale },
    { from: right, to: box.x + box.width + margin, scaleX: scale, origin: right - (part.margin + part.cap + part.middle) * scale },
  ];
  for (const { from, to, scaleX, origin } of pieces) {
    const until = Math.min(to, end);
    if (until - from <= 1e-6) continue;
    g.rect(from, top, until - from, box.height + 2 * margin)
      .fill({ texture: part.texture, color: tint.color, alpha: tint.alpha, textureSpace: 'global', matrix: new Matrix(scaleX, 0, 0, scale, origin, top) });
  }
}

