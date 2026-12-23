import { getTokenRingOuterDiameter, tokenArtBox } from '../pixi/token-renderer/tokenRingMetrics';
import type { ShownLook } from './shownLook';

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

/** One part of a token as drawn. `clip` is the radius of the disc around the centre that cuts the art, null for none. */
export type LaidPart =
  | { readonly part: 'effect'; readonly index: number; readonly box: LookBox }
  | { readonly part: 'background'; readonly box: LookBox }
  | { readonly part: 'art'; readonly box: LookBox; readonly clip: number | null }
  | { readonly part: 'ring'; readonly box: LookBox }
  | { readonly part: 'over'; readonly box: LookBox };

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

/**
 * Where each part of a token with `look` lies on a `footprint`, and the order they are drawn in:
 * effects behind, background, art, ring, the art over the ring, effects in front. A ring of span 1
 * and the token's own art lie exactly where Atlas always drew them (`tokenRingMetrics.ts`): framed
 * art fills the disc inside the ring, unframed art keeps its proportions within the ring's outer
 * edge. `art` is the size of the art's picture, which only unframed art keeps the proportions of.
 * The canvas, floors below, portraits and the players' page all lay tokens out by it.
 */
export function layOutLook(look: ShownLook, footprint: LookFootprint, art: { readonly width: number; readonly height: number }): LookLayout {
  const { diameter, inset } = footprint;
  const tokenDiameter = getTokenRingOuterDiameter(diameter, inset);
  const framed = look.ring !== null;
  const own = tokenArtBox(diameter, inset, framed, art.width, art.height);
  const artBox = centred(own.width * look.art.scale, own.height * look.art.scale, look.art.x * tokenDiameter, look.art.y * tokenDiameter);
  const square = (span: number): LookBox => centred(span * tokenDiameter, span * tokenDiameter);
  const effects = (at: 'behind' | 'front'): LaidPart[] => look.effects.flatMap((effect, index) => (effect.at === at ? [{ part: 'effect' as const, index, box: square(effect.span) }] : []));

  const parts: LaidPart[] = [
    ...effects('behind'),
    ...(look.background ? [{ part: 'background' as const, box: framed ? centred(diameter, diameter) : square(1) }] : []),
    { part: 'art', box: artBox, clip: framed ? diameter / 2 : null },
    ...(look.ring ? [{ part: 'ring' as const, box: square(look.ring.span) }] : []),
    ...(look.over ? [{ part: 'over' as const, box: artBox }] : []),
    ...effects('front'),
  ];
  const drawn = parts.map((part) => (part.part === 'art' && part.clip !== null ? within(part.box, centred(part.clip * 2, part.clip * 2)) : part.box));
  return { parts, bounds: around(drawn), tokenDiameter };
}
