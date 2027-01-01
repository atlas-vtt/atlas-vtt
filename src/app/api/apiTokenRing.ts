import { tokenCropPlacement } from '../packages/components/asset-manager/token-creator/cropMath';
import { builtInRingPicture, IRON_RING_ID, shownBuiltInRing } from '../tokenLooks/builtInRings';
import { layOutLook, type LaidPart, type LookBox } from '../tokenLooks/lookLayout';
import { lookSource } from '../tokenLooks/lookSource';
import { resolveShownLook } from '../tokenLooks/resolveLook';
import type { ShownRing } from '../tokenLooks/shownLook';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../pixi/token-renderer/tokenSizing';
import type { PictureCircle, TokenRing } from './apiTypes';

/** The cell a medium token is measured on: the ring's share of a token barely changes with the grid's size. */
const CELL = 70;

type LaidArt = Extract<LaidPart, { part: 'art' }>;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** How far around `point` the art shows on every side: inside its box and what clips it. */
function artAround(point: Point, { box, clip }: LaidArt): number {
  const inside = (frame: LookBox): number => Math.min(point.x - frame.x, frame.x + frame.width - point.x, point.y - frame.y, frame.y + frame.height - point.y);
  const clipped = clip === null ? Infinity : 'radius' in clip ? clip.radius - Math.hypot(point.x, point.y) : inside(clip.box);
  return Math.min(inside(box), clipped);
}

/** A ring over a picture handed in, and the side of that picture as drawn, in token diameters. */
interface LaidRing {
  readonly over: TokenRing;
  readonly side: number;
}

/**
 * `ring` over a picture handed to `libraryTokens.create`, which crops its middle (`convertTokenArt`'s crop,
 * `tokenCropPlacement` at zoom 1) for art that `layOutLook` lays out as the map draws a token without choices.
 * `opening` is the part of the opening the art fills; null where it fills none of it.
 */
function ringOver(ring: ShownRing, picture: string): LaidRing | null {
  // The drawing leaves out a shape whose picture it cannot load (`TokenLookDrawing`).
  const drawn = ring.shape && !lookSource.pictureUrl(ring.shape) ? { ...ring, shape: null } : ring;
  const look = resolveShownLook({}, null, drawn.id, () => drawn);
  const { parts, tokenDiameter } = layOutLook(look, { diameter: computeTokenPixelSize(CELL, 1), inset: computeTokenStrokeWidth(CELL) }, { width: 1, height: 1 });
  const art = parts.find((laid): laid is LaidArt => laid.part === 'art')!;
  const frame = parts.find((laid) => laid.part === 'ring')!.box;
  // The ring's picture spans `frame`; its opening is measured in half the picture's width from the picture's centre.
  const half = frame.width / 2;
  const centre = { x: frame.x + half, y: frame.y + frame.height / 2 };
  const opening = { x: centre.x + drawn.opening.x * half, y: centre.y + drawn.opening.y * half };
  const radius = Math.min(drawn.opening.radius * half, artAround(opening, art));
  if (!(radius > 0)) return null;
  const pictureSide = art.box.width * tokenCropPlacement(1, { x: 0, y: 0 }).width;
  const circle = ({ x, y }: Point, r: number): PictureCircle => Object.freeze({
    x: 0.5 + (x - art.box.x - art.box.width / 2) / pictureSide,
    y: 0.5 + (y - art.box.y - art.box.height / 2) / pictureSide,
    radius: r / pictureSide,
  });
  return { over: Object.freeze({ opening: circle(opening, radius), outer: circle(centre, half), picture }), side: pictureSide / tokenDiameter };
}

/**
 * `ring` as the map draws it around a medium token without choices. Where there is none or its picture is not there yet,
 * iron, which the map then draws. Where its opening shows no art, iron too: no crop is right for a ring that shows none,
 * and a circle of no size over a picture drawn at no size has no finite answer.
 */
function laidRing(ring: ShownRing | null): LaidRing {
  const url = ring && lookSource.pictureUrl(ring.picture);
  return (url ? ringOver(ring, url) : null) ?? ringOver(shownBuiltInRing(IRON_RING_ID)!, builtInRingPicture(IRON_RING_ID)!)!;
}

/** `libraryTokens.ring`: the default ring of a medium token over a picture handed to `libraryTokens.create`. */
export function tokenRing(): TokenRing {
  return laidRing(lookSource.defaultRing()).over;
}

/**
 * How wide a picture handed to `libraryTokens.create` lies on a medium token in `ring`, in token diameters, by the same
 * layout `tokenRing` answers from. None counts as iron there, so art framed by that answer still fits a ring put on later.
 */
export const pictureSpan = (ring: ShownRing | null): number => laidRing(ring).side;
