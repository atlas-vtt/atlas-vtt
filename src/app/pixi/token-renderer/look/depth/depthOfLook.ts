import type { Texture } from 'pixi.js';
import { layOutLook, type LookBox, type LookLayout } from '../../../../tokenLooks/lookLayout';
import { builtInRingRelief } from '../../../../tokenLooks/builtInRings';
import { PORTRAIT_FOOTPRINT } from '../../../../tokenLooks/portraitLayout';
import type { ShownLook } from '../../../../tokenLooks/shownLook';
import { scaledBox, type DrawnPart } from '../lookParts';
import { withSmallerCopies } from '../LookMotion';
import { backgroundFill, overFill, ringFill, type PartInputs } from '../partFills';
import { depthPart, showsDepth, type DepthParts } from './depthPart';
import type { PaintedAt } from './paintedShade';

type OverPart = Extract<LookLayout['parts'][number], { part: 'over' }>;

/** Where the art comes over the ring; a painted mask says no direction, so its art leans out all round. */
function overOf(laid: OverPart, at: PartInputs): DepthParts['over'] {
  if (laid.cut === 'mask') {
    const picture = overFill(at, 'mask', laid.box);
    return picture && { at: 0, width: 360, picture, painted: true };
  }
  const { arc } = laid.cut;
  // From the middle on: how near the ring the art may lie over it goes by where it is seen, which only the shader knows.
  const cut = { arc, none: 0, full: Math.max(laid.box.width, laid.box.height) * 1e-3 };
  return { at: arc.at, width: arc.width, picture: arc.erasures?.length ? overFill(at, cut, laid.box) : null, painted: false };
}

/** Where the shadow of `art` was painted on a vellum made for `look`: in a portrait (`vellumFrame`), whatever the token's size on the map. */
function paintedAt(look: ShownLook, art: Texture): PaintedAt | null {
  const { parts } = layOutLook(look, PORTRAIT_FOOTPRINT, art);
  const box = (part: 'art' | 'background'): LookBox | undefined => parts.find((entry) => entry.part === part)?.box;
  const [lay, back] = [box('art'), box('background')];
  return lay && back && back.width > 0 && back.height > 0 ? { art: lay, back } : null;
}

/** The form of a ring that comes with Atlas: null for any other and where its picture cannot be had, undefined while that loads. */
function reliefOf({ look: { ring }, holdOwn }: PartInputs): NonNullable<DepthParts['ring']>['relief'] | undefined {
  const relief = ring && builtInRingRelief(ring.id);
  const hold = relief && holdOwn(relief.picture);
  if (!hold || hold.failed) return null;
  return hold.texture ? { texture: hold.texture, gloss: relief.gloss } : undefined;
}

/** The parts of `layout` that lie at depths of their own; null while the ring or the art is not there. */
function partsOf(layout: LookLayout, at: PartInputs, moves: boolean): DepthParts | null {
  const { look, art, shape } = at;
  const laid = <K extends LookLayout['parts'][number]['part']>(part: K): Extract<LookLayout['parts'][number], { part: K }> | undefined =>
    layout.parts.find((entry): entry is Extract<LookLayout['parts'][number], { part: K }> => entry.part === part);
  const artPart = laid('art');
  const ringTexture = ringFill(at);
  const relief = reliefOf(at);
  if (!art || !artPart || (look.ring && !ringTexture) || relief === undefined) return null;
  // An opening closed to a point shows no art, which only the flat drawing knows.
  if (artPart.clip && 'radius' in artPart.clip && artPart.clip.radius <= 0) return null;

  // The light on it is read from its smaller copies, which art that moves comes without.
  withSmallerCopies(art);
  const ringBox = laid('ring')?.box;
  const box = ringBox && scaledBox(ringBox, at.ringScale);
  const half = box ? box.width / 2 : 0;
  const ring = look.ring && ringTexture && box
    ? {
      texture: ringTexture, moves: at.motion.ring(look.ring, at.tint) !== null, box, tint: at.tint, clear: look.ring.builtIn, relief,
      rim: { x: box.x + half * (1 + look.ring.opening.x), y: box.y + box.height / 2 + half * look.ring.opening.y, radius: half * look.ring.opening.radius, meets: (half * look.ring.opening.radius) / Math.max(1, at.ringScale) },
    }
    : null;

  const backPart = laid('background');
  const fill = backPart ? backgroundFill(at, backPart.box) : null;
  const overPart = laid('over');
  return {
    radius: layout.tokenDiameter / 2,
    art: { texture: art, box: artPart.box },
    moves,
    back: fill && backPart ? { ...fill, box: backPart.box, painted: look.background?.kind === 'picture' ? paintedAt(look, art) : null } : null,
    ring,
    clip: artPart.clip,
    shape,
    over: overPart && ring ? overOf(overPart, at) : null,
  };
}

/**
 * The look drawn with depth: one part in place of its background, art, ring and the art over the ring. Null where the
 * look is flat, and where it cannot be drawn so (yet): its flat parts stand in.
 */
export function depthOfLook(layout: LookLayout, at: PartInputs, moves: boolean): DrawnPart | null {
  const parts = at.look.depth ? partsOf(layout, at, moves) : null;
  return parts && showsDepth(parts) ? depthPart(parts) : null;
}
