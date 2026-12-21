import type { LeafView } from './leafDepth';
import { leafPages, leafReach, type Box, type LeafPlan } from './leafPlan';
import { stripAngles } from './leafShape';

/**
 * The keyframes of a turning leaf and of the light and shadow it makes, each a function of the leaf's angle sampled
 * along the turn, so every part keeps step with the leaf under one easing: only `transform` and `opacity` move. Pure.
 */

/** Samples along the turn; the easing is the animation's, between them the values change linearly. */
const SAMPLES = 16;
/** How dark a face is at its darkest, upright and lit from the reader's side. */
const SHADE = 0.16;
/** How dark the fold by the spine is at its darkest. */
const FOLD = 0.8;
/** How dark the shadow the leaf casts is at its darkest. */
const CAST = 0.75;
/** The widest the cast shadow reaches past the leaf's edge, as a share of the page's width. */
const CAST_REACH = 0.42;

const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/** The angles of the samples along the turn. */
function sampledAngles(plan: LeafPlan): number[] {
  return Array.from({ length: SAMPLES + 1 }, (_, at) => plan.from + ((plan.to - plan.from) * at) / SAMPLES);
}

/**
 * The box in the layer the leaf covers on screen while its strips stand at `angles`, from the hinge out, seen from
 * `view` over the hinge: it rises toward the reader, so it is seen larger.
 */
export function leafExtent(plan: LeafPlan, angles: readonly number[], view: LeafView): Box {
  const width = leafReach(plan) / Math.max(1, angles.length);
  const pages = leafPages(plan);
  const [top, bottom] = [pages.top, pages.top + pages.height];
  let across = 0;
  let raised = 0;
  let [left, right, high, low] = [plan.hinge, plan.hinge, top, bottom];
  for (const angle of angles) {
    across += width * Math.cos(rad(angle));
    raised += width * Math.sin(rad(angle));
    const scale = 1 / (1 - raised / view.perspective);
    const x = plan.hinge + plan.side * across * scale;
    [left, right] = [Math.min(left, x), Math.max(right, x)];
    [high, low] = [Math.min(high, view.originY - (view.originY - top) * scale), Math.max(low, view.originY + (bottom - view.originY) * scale)];
  }
  return { left, top: high, width: right - left, height: low - high };
}

export type Frames = Keyframe[];

/** Each strip's angle at each sample, cached per turn: over two pages and of one, either way. */
const shapeCache = new Map<string, readonly (readonly number[])[]>();
const angleCache = new Map<string, readonly number[]>();

function cachedAngles(plan: LeafPlan): readonly number[] {
  const key = `${plan.from}|${plan.to}`;
  let angles = angleCache.get(key);
  if (!angles) {
    angles = sampledAngles(plan);
    angleCache.set(key, angles);
  }
  return angles;
}

function shapes(plan: LeafPlan): readonly (readonly number[])[] {
  const key = `${plan.from}|${plan.to}`;
  let curve = shapeCache.get(key);
  if (!curve) {
    curve = cachedAngles(plan).map((angle) => stripAngles(angle, Math.max(plan.from, plan.to)));
    shapeCache.set(key, curve);
  }
  return curve;
}

const frameCache = new Map<string, Frames>();
const castCache = new Map<string, Frames>();
const MAX_CAST_CACHE = 64;

function cachedFrames(key: string, build: () => Frames): Frames {
  let frames = frameCache.get(key);
  if (!frames) {
    frames = build();
    frameCache.set(key, frames);
  }
  return frames;
}

function cachedCastFrames(key: string, build: () => Frames): Frames {
  let frames = castCache.get(key);
  if (!frames) {
    if (castCache.size >= MAX_CAST_CACHE) castCache.clear();
    frames = build();
    castCache.set(key, frames);
  }
  return frames;
}

/** Strip `strip` turns about the edge it shares with the strip before it, by what it turns further than that one. */
export function stripFrames(plan: LeafPlan, strip: number): Frames {
  return cachedFrames(`strip|${plan.from}|${plan.to}|${plan.side}|${strip}`, () => shapes(plan).map((angles) => {
    const turned = (angles[strip] ?? 0) - (strip > 0 ? (angles[strip - 1] ?? 0) : 0);
    return { transform: `rotateY(${-plan.side * turned}deg)` };
  }));
}

/** A strip's face goes darker as it stands up from the page and turns from the light: the face seen at 0 up to 90, the other from 90. */
export function shadeFrames(plan: LeafPlan, strip: number, face: 0 | 180): Frames {
  return cachedFrames(`shade|${plan.from}|${plan.to}|${strip}|${face}`, () => shapes(plan).map((angles) => {
    const angle = angles[strip] ?? 0;
    const turned = face === 0 ? 1 - Math.cos(rad(Math.min(angle, 90))) : 1 + Math.cos(rad(Math.max(angle, 90)));
    return { opacity: SHADE * turned };
  }));
}

/**
 * The pages beside the spine lie in the shadow of the leaf standing over it, both alike and darkest upright, so the
 * page the leaf has just left does not lie lit at once as the leaf passes edge on.
 */
export function spineFrames(plan: LeafPlan): Frames {
  return cachedFrames(`spine|${plan.from}|${plan.to}`, () => cachedAngles(plan).map((angle) => ({ opacity: Math.sin(rad(angle)) ** 2 })));
}

/** The paper bends at the spine as the leaf stands up: darkest upright, none lying flat. */
export function foldFrames(plan: LeafPlan): Frames {
  return cachedFrames(`fold|${plan.from}|${plan.to}`, () => cachedAngles(plan).map((angle) => ({ opacity: FOLD * Math.sin(rad(angle)) })));
}

/**
 * The shadow the leaf casts past its free edge onto the page under it, on the side it lies at `face`: a strip of the
 * box's width, scaled from its near edge, that follows the leaf's edge seen in perspective, widens as the leaf rises
 * and is darkest half way up.
 */
export function castFrames(plan: LeafPlan, face: 0 | 180, clip: Box, view: LeafView): Frames {
  const pages = leafPages(plan);
  const reach = leafReach(plan);
  const key = `${plan.from}|${plan.to}|${plan.side}|${face}|${plan.hinge}|${reach}|${pages.top}|${pages.height}|${clip.left}|${clip.width}|${view.perspective}|${view.originY}`;
  return cachedCastFrames(key, () => {
    const outward = face === 0 ? plan.side : -plan.side;
    const angles = cachedAngles(plan);
    return shapes(plan).map((strips, at) => {
      const angle = angles[at] ?? 0;
      const away = face === 0 ? angle : 180 - angle;
      const lifted = away > 0 && away <= 90;
      const seen = leafExtent(plan, strips, view);
      const edge = (outward === 1 ? seen.left + seen.width : seen.left) - clip.left;
      const scale = Math.min(CAST_REACH, CAST_REACH * Math.sin(rad(away)) * 1.4);
      const x = outward === 1 ? edge : edge - clip.width;
      // Darkest a third of the way up; the leaf upright still darkens the gutter on both sides.
      const dark = Math.sin(rad(away)) * Math.min(1, 2.2 * Math.cos(rad(away)) + 0.35);
      return { transform: `translateX(${x}px) scaleX(${lifted ? Math.max(0.001, scale) : 0.001})`, opacity: lifted ? CAST * dark : 0 };
    });
  });
}

/** One page standing up on its edge is whole up to this angle. */
const FADE_FROM = 50;

/** One page fades to nothing as it stands up on its edge, so it is gone edge on; coming back it shows as it leans down. */
export function fadeFrames(plan: LeafPlan): Frames {
  return cachedFrames(`fade|${plan.from}|${plan.to}`, () => cachedAngles(plan).map((angle) => ({ opacity: Math.min(1, Math.max(0, (90 - angle) / (90 - FADE_FROM))) })));
}
