import type { LookLayout } from '../../../../tokenLooks/lookLayout';
import { scaledBox, type DrawnPart } from '../lookParts';
import { withSmallerCopies } from '../LookMotion';
import { backgroundFill, overFill, ringFill, type PartInputs } from '../partFills';
import { depthPart, showsDepth, type DepthParts } from './depthPart';

/** How dark the art's shade is on what lies behind it: a picture (a vellum) mostly has one painted on it, a colour none. */
const SHADE = { picture: 0.1, plain: 0.24 } as const;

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

/** The parts of `layout` that lie at depths of their own; null while the ring or the art is not there. */
function partsOf(layout: LookLayout, at: PartInputs, moves: boolean): DepthParts | null {
  const { look, art, shape } = at;
  const laid = <K extends LookLayout['parts'][number]['part']>(part: K): Extract<LookLayout['parts'][number], { part: K }> | undefined =>
    layout.parts.find((entry): entry is Extract<LookLayout['parts'][number], { part: K }> => entry.part === part);
  const artPart = laid('art');
  const ringTexture = ringFill(at);
  if (!art || !artPart || (look.ring && !ringTexture)) return null;
  // An opening closed to a point shows no art, which only the flat drawing knows.
  if (artPart.clip && 'radius' in artPart.clip && artPart.clip.radius <= 0) return null;

  // Its shadows are blurred by its smaller copies, which art that moves comes without.
  withSmallerCopies(art);
  const ringBox = laid('ring')?.box;
  const box = ringBox && scaledBox(ringBox, at.ringScale);
  const half = box ? box.width / 2 : 0;
  const ring = look.ring && ringTexture && box
    ? {
      texture: ringTexture, box, tint: at.tint, clear: look.ring.builtIn,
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
    back: fill && backPart ? { ...fill, box: backPart.box, shade: look.background?.kind === 'picture' ? SHADE.picture : SHADE.plain } : null,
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
