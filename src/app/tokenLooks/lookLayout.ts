import { getTokenRingOuterDiameter, tokenArtBox } from '../pixi/token-renderer/tokenRingMetrics';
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
 * its painted mask, which lies over the same box, or `below`: only what lies above the token's centre is drawn.
 */
export type LaidPart =
  | { readonly part: 'effect'; readonly index: number; readonly box: LookBox }
  | { readonly part: 'background'; readonly box: LookBox; readonly clip: LookClip }
  | { readonly part: 'art'; readonly box: LookBox; readonly clip: LookClip }
  | { readonly part: 'ring'; readonly box: LookBox }
  | { readonly part: 'over'; readonly box: LookBox; readonly cut: 'mask' | 'below' };

export interface LookLayout {
  /** In drawing order, back to front. */
  readonly parts: readonly LaidPart[];
  /** Around every part: where the token may draw past its footprint. */
  readonly bounds: LookBox;
  /** The ring's outer diameter at span 1: one token diameter, what spans and offsets are measured in. */
  readonly tokenDiameter: number;
}

const centred = (width: number, height: number, cx = 0, cy = 0): LookBox => ({ x: cx - width / 2, y: cy - height / 2, width, height });

function within(box: LookBox, frame: LookBox): LookBox {
  const x = Math.max(box.x, frame.x);
  const y = Math.max(box.y, frame.y);
  return { x, y, width: Math.max(0, Math.min(box.x + box.width, frame.x + frame.width) - x), height: Math.max(0, Math.min(box.y + box.height, frame.y + frame.height) - y) };
}

function around(boxes: readonly LookBox[]): LookBox {
  const minX = Math.min(...boxes.map(({ x }) => x));
  const minY = Math.min(...boxes.map(({ y }) => y));
  const maxX = Math.max(...boxes.map(({ x, width }) => x + width));
  const maxY = Math.max(...boxes.map(({ y, height }) => y + height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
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

/** The radius of the disc the art fills: a built-in ring's is the token's own, an own ring's its opening. */
const discRadius = (ring: ShownRing, diameter: number, tokenDiameter: number): number =>
  (ring.builtIn ? diameter / 2 : (ring.opening.radius * ring.span * tokenDiameter * UNDER_BAND) / 2);

/** The art's size: a whole picture's by its longer side, the token's own as Atlas always drew it, within `radius` where it is framed. */
function artSize({ art }: ShownLook, { diameter, inset }: LookFootprint, tokenDiameter: number, radius: number | null, picture: { readonly width: number; readonly height: number }): { width: number; height: number } {
  if (art.picture) {
    const longest = Math.max(picture.width, picture.height) || 1;
    const side = (art.scale * tokenDiameter) / longest;
    return { width: (picture.width || 1) * side, height: (picture.height || 1) * side };
  }
  const own = tokenArtBox(radius === null ? diameter : radius * 2, inset, radius !== null, picture.width, picture.height);
  return { width: own.width * art.scale, height: own.height * art.scale };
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
  const tokenDiameter = getTokenRingOuterDiameter(diameter, inset);
  const radius = ring && discRadius(ring, diameter, tokenDiameter);
  const frame = ring && ringBox(ring, tokenDiameter);
  const size = artSize(look, footprint, tokenDiameter, radius, art);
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
    ...(frame ? [{ part: 'ring' as const, box: frame }] : []),
    ...(look.over ? [{ part: 'over' as const, box: artBox, cut: look.over.kind === 'mask' ? 'mask' as const : 'below' as const }] : []),
    ...effects('front'),
  ];
  const drawn = parts.map((part) => (part.part === 'art' && part.clip !== null ? within(part.box, clipBox(part.clip)) : part.box));
  return { parts, bounds: around(drawn), tokenDiameter };
}
