import { CanvasSource, Texture } from 'pixi.js';
import { luminance } from '../../styles/designTokens';
import { hexColorOf } from './colorUtils';
import { textureCanvas } from './textureCanvas';

/**
 * The shapes the map's own UI is made of (gauges, buttons, nameplates), painted once on a canvas and
 * shared by everything that shows them. Drawn as vectors they had stepped edges: the map has four
 * samples a pixel, and a bright rim against a dark face shows each of them. A painted shape has the
 * browser's own edges and a real soft shadow, and mipmaps keep both at any zoom.
 */

/** Pixels a shape's height is painted with: more than any zoom shows it with on a dense screen, bar the closest. */
const PAINTED_HEIGHT = 192;
/** The soft shadow under a raised shape, as shares of its height: `$shadow-elevated`, small. Under a pale face it is lighter, or it reads as a dirty rim. */
const SHADOW = { blur: 0.3, drop: 0.07, alpha: 0.4, underPale: 0.3 } as const;
const PALE = 0.5;
/** Clear space around a shape, as a share of its height: the shadow's reach, or an edge's own softness. */
const RAISED_MARGIN = SHADOW.blur + SHADOW.drop;
const FLAT_MARGIN = 0.05;
/** The straight piece between a shape's caps, as a share of its height: what is stretched to the width drawn. */
const MIDDLE = 0.1;

/** A painted shape and where it lies in its texture, in texture pixels. */
export interface UIPart {
  readonly texture: Texture;
  /** Texture pixels per unit of the shape's height. */
  readonly scale: number;
  /** Clear pixels on every side of the shape. */
  readonly margin: number;
  /** The size of each cap, across and down. */
  readonly cap: number;
  /** The size of the piece between the caps, across and down. */
  readonly middle: number;
}

/** A shape with a face and a hairline of its own, its shadow under it. */
export interface RaisedPaint {
  readonly face: number;
  readonly border: number;
  /** The hairline's width as a share of the shape's height. */
  readonly hairline: number;
}

const parts = new Map<string, UIPart | null>();

/**
 * A capsule (a box where `round` is false): raised in `paint`'s colours, or flat and white for a tint.
 * Null where no 2D canvas is available.
 */
export function capsulePart(round: boolean, paint: RaisedPaint | null): UIPart | null {
  const key = `${round}|${paint ? `${paint.face}|${paint.border}|${paint.hairline.toFixed(3)}` : ''}`;
  return cached(key, () => paintCapsule(round, paint));
}

/** A flat white ring, `thickness` of its diameter thick, for a tint. */
export function ringPart(thickness: number): UIPart | null {
  return cached(`ring|${thickness.toFixed(3)}`, () => paintRing(thickness));
}

function cached(key: string, paint: () => UIPart | null): UIPart | null {
  let part = parts.get(key);
  if (part === undefined) {
    part = paint();
    // A canvas that is missing now (a test, a context lost) may be there next time
    if (part) parts.set(key, part);
  }
  return part;
}

function paintCapsule(round: boolean, paint: RaisedPaint | null): UIPart | null {
  const height = PAINTED_HEIGHT;
  const margin = Math.ceil(height * (paint ? RAISED_MARGIN : FLAT_MARGIN));
  const cap = height / 2;
  const middle = Math.round(height * MIDDLE);
  // As high as it is wide, so that it stretches both ways
  const width = 2 * cap + middle;
  const drawn = textureCanvas(width + 2 * margin, width + 2 * margin);
  if (!drawn) return null;
  const { canvas, context } = drawn;
  const shape = (inset: number): void => {
    context.beginPath();
    context.roundRect(margin + inset, margin + inset, width - 2 * inset, width - 2 * inset, round ? cap - inset : 0);
    context.fill();
  };
  if (paint) {
    context.save();
    context.shadowColor = `rgba(0, 0, 0, ${luminance(paint.face) > PALE ? SHADOW.underPale : SHADOW.alpha})`;
    context.shadowBlur = height * SHADOW.blur;
    context.shadowOffsetY = height * SHADOW.drop;
    context.fillStyle = hexColorOf(paint.border);
    shape(0);
    context.restore();
    context.fillStyle = hexColorOf(paint.face);
    shape(height * paint.hairline);
  } else {
    context.fillStyle = '#ffffff';
    shape(0);
  }
  return { texture: mipmapped(canvas), scale: height, margin, cap, middle };
}

function paintRing(thickness: number): UIPart | null {
  const size = PAINTED_HEIGHT;
  const margin = Math.ceil(size * FLAT_MARGIN);
  const drawn = textureCanvas(size + 2 * margin, size + 2 * margin);
  if (!drawn) return null;
  const { canvas, context } = drawn;
  const width = size * thickness;
  context.strokeStyle = '#ffffff';
  context.lineWidth = width;
  context.beginPath();
  context.arc(margin + size / 2, margin + size / 2, (size - width) / 2, 0, Math.PI * 2);
  context.stroke();
  return { texture: mipmapped(canvas), scale: size, margin, cap: size / 2, middle: 0 };
}

function mipmapped(canvas: HTMLCanvasElement): Texture {
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' }) });
}
