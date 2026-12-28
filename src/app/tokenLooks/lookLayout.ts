import { getTokenRingOuterDiameter } from '../pixi/token-renderer/tokenRingMetrics';
import { arcCut, arcShades, type ArcCut } from './overArc';
import type { ShownLook, ShownRing } from './shownLook';

/** A box around the token's centre: its top left corner from the centre, and its size, in world pixels. */
export interface LookBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The token's footprint as the grid gives it (`tokenSizing.ts`): its art disc's diameter and the inset its ring covers. */
export interface LookFootprint {
  readonly diameter: number;
  readonly inset: number;
}

/** What cuts the art and what lies behind it: a disc around the token's centre, the ring's `shape` picture laid over `box`, or nothing (null). */
export type LookClip = { readonly radius: number } | { readonly box: LookBox } | null;

/**
 * One part of a token as drawn. The art over the ring is the art again, cut by nothing but
 * its painted mask, which lies over the same box, or the slice around the token's centre it is drawn in (`ArcCut`).
 */
export type LaidPart =
  | { readonly part: 'effect'; readonly index: number; readonly box: LookBox }
  | { readonly part: 'background'; readonly box: LookBox; readonly clip: LookClip }
  | { readonly part: 'art'; readonly box: LookBox; readonly clip: LookClip }
  | { readonly part: 'ring'; readonly box: LookBox }
  | { readonly part: 'over'; readonly box: LookBox; readonly cut: 'mask' | ArcCut };

export interface LookLayout {
  /** In drawing order, back to front. */
  readonly parts: readonly LaidPart[];
  /** Around every part: where the token may draw past its footprint. */
  readonly bounds: LookBox;
  /** The ring's outer diameter at span 1: one token diameter, what spans and offsets are measured in. */
  readonly tokenDiameter: number;
}

const centred = (width: number, height: number, cx = 0, cy = 0): LookBox => ({ x: cx - width / 2, y: cy - height / 2, width, height });

/** What of `box` lies inside `frame`; null where nothing does. */
function within(box: LookBox, frame: LookBox): LookBox | null {
  const x = Math.max(box.x, frame.x);
  const y = Math.max(box.y, frame.y);
  const width = Math.min(box.x + box.width, frame.x + frame.width) - x;
  const height = Math.min(box.y + box.height, frame.y + frame.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

function around(boxes: readonly LookBox[]): LookBox {
  if (boxes.length === 0) return centred(0, 0);
  const minX = Math.min(...boxes.map(({ x }) => x));
  const minY = Math.min(...boxes.map(({ y }) => y));
  const maxX = Math.max(...boxes.map(({ x, width }) => x + width));
  const maxY = Math.max(...boxes.map(({ y, height }) => y + height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** The box around a polygon's points (x, y pairs). */
export function boxOf(polygon: readonly number[]): LookBox {
  const xs = polygon.filter((_, index) => index % 2 === 0);
  const ys = polygon.filter((_, index) => index % 2 === 1);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The box around what a clip lets through. */
const clipBox = (clip: NonNullable<LookClip>): LookBox => ('radius' in clip ? centred(clip.radius * 2, clip.radius * 2) : clip.box);

/** How far art reaches under the band of an own ring, by its opening's radius: no gap shows, and little enough that a thin band covers it. */
const UNDER_BAND = 1.04;

/** The ring's box: a built-in ring's picture on the token's centre, an own ring's opening on it, so uneven wings leave the art centred. */
function ringBox(ring: ShownRing, tokenDiameter: number): LookBox {
  const width = ring.span * tokenDiameter;
  const middle = ring.builtIn ? { x: 0, y: 0 } : ring.opening;
  return centred(width, width * ring.aspect, (-middle.x * width) / 2, (-middle.y * width) / 2);
}

/**
 * The radius of the disc the art fills: a built-in ring's is the token's own, an own ring's its opening's
 * and a little under the band, never past the edge of the ring's picture.
 */
function discRadius(ring: ShownRing, diameter: number, tokenDiameter: number): number {
  if (ring.builtIn) return diameter / 2;
  const { x, y, radius } = ring.opening;
  const reach = Math.max(0, Math.min(radius * UNDER_BAND, 1 - Math.abs(x), ring.aspect - Math.abs(y)));
  return (reach * ring.span * tokenDiameter) / 2;
}

/**
 * The art's size: a whole picture's by its longer side; the token's own as Atlas always drew it, filling
 * the disc of a ring (all of a shape that is no circle) or, without one, within the token's diameter.
 */
function artSize(look: ShownLook, tokenDiameter: number, radius: number | null, picture: { readonly width: number; readonly height: number }): { width: number; height: number } {
  const { art } = look;
  const width = picture.width || 1;
  const height = picture.height || 1;
  const longest = Math.max(width, height);
  if (art.picture) return { width: (width * art.scale * tokenDiameter) / longest, height: (height * art.scale * tokenDiameter) / longest };
  if (radius === null) return { width: (tokenDiameter * width * art.scale) / longest, height: (tokenDiameter * height * art.scale) / longest };
  const { ring } = look;
  const reach = ring?.shape && ring.opening.reach ? (ring.opening.reach * UNDER_BAND * ring.span * tokenDiameter) / 2 : 0;
  const side = Math.max(radius, reach) * 2 * art.scale;
  return { width: side, height: side };
}

/**
 * Where each part of a token with `look` lies on a `footprint`, and the order they are drawn in:
 * effects behind, background, art, ring, the art over the ring, effects in front. A ring of span 1
 * and the token's own art lie exactly where Atlas always drew them (`tokenRingMetrics.ts`): framed
 * art fills the disc inside the ring, unframed art keeps its proportions within the ring's outer
 * edge. `art` is the size of the art's picture, whose proportions a whole picture and unframed art keep.
 * The canvas, floors below, portraits and the players' page all lay tokens out by it.
 */
export function layOutLook(look: ShownLook, footprint: LookFootprint, art: { readonly width: number; readonly height: number }): LookLayout {
  const { diameter, inset } = footprint;
  const { ring } = look;
  // Without an inset (a portrait) the footprint is the ring's whole width.
  const tokenDiameter = inset === 0 ? diameter : getTokenRingOuterDiameter(diameter, inset);
  const radius = ring && discRadius(ring, diameter, tokenDiameter);
  const frame = ring && ringBox(ring, tokenDiameter);
  const size = artSize(look, tokenDiameter, radius, art);
  const artBox = centred(size.width, size.height, look.art.x * tokenDiameter, look.art.y * tokenDiameter);
  const clip: LookClip = ring?.shape && frame ? { box: frame } : radius === null ? null : { radius };
  const behind: { box: LookBox; clip: LookClip } = clip === null
    ? { box: centred(tokenDiameter, tokenDiameter), clip: { radius: tokenDiameter / 2 } }
    : { box: clipBox(clip), clip };
  const effects = (at: 'behind' | 'front'): LaidPart[] => look.effects.flatMap((effect, index) =>
    (effect.at === at ? [{ part: 'effect' as const, index, box: centred(effect.span * tokenDiameter, effect.span * tokenDiameter) }] : []));

  const parts: LaidPart[] = [
    ...effects('behind'),
    ...(look.background ? [{ part: 'background' as const, ...behind }] : []),
    { part: 'art', box: artBox, clip },
    // Without a ring the art lies whole already: nothing of it rises over anything.
    ...(frame ? [{ part: 'ring' as const, box: frame }] : []),
    ...(frame && look.over ? [{ part: 'over' as const, box: artBox, cut: look.over.kind === 'mask' ? 'mask' as const : arcCut(look.over.arc, (ring.opening.radius * ring.span * tokenDiameter) / 2) }] : []),
    ...effects('front'),
  ];
  const drawn = parts.flatMap((part) => {
    if (part.part === 'art' && part.clip !== null) return within(part.box, clipBox(part.clip)) ?? [];
    if (part.part === 'over' && part.cut !== 'mask') return arcShades(part.cut, part.box).flatMap(({ pieces }) => pieces.map(boxOf));
    return [part.box];
  });
  return { parts, bounds: around(drawn), tokenDiameter };
}
