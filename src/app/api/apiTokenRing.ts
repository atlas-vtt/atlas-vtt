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

/**
 * `ring` over a picture handed to `libraryTokens.create`, which crops its middle (`convertTokenArt`'s crop,
 * `tokenCropPlacement` at zoom 1) for art that `layOutLook` lays out as the map draws a token without choices.
 * `opening` is the part of the opening the art fills; null where it fills none of it.
 */
function ringOver(ring: ShownRing, picture: string): TokenRing | null {
  // The drawing leaves out a shape whose picture it cannot load (`TokenLookDrawing`).
  const drawn = ring.shape && !lookSource.pictureUrl(ring.shape) ? { ...ring, shape: null } : ring;
  const look = resolveShownLook({}, null, drawn.id, () => drawn);
  const { parts } = layOutLook(look, { diameter: computeTokenPixelSize(CELL, 1), inset: computeTokenStrokeWidth(CELL) }, { width: 1, height: 1 });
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
  return Object.freeze({ opening: circle(opening, radius), outer: circle(centre, half), picture });
}

/**
 * `libraryTokens.ring`: the default ring of a medium token over a picture handed to `libraryTokens.create`, as the map
 * draws it around a token without choices. Where the default is none or its picture is not there yet, iron's, which the
 * map then draws. Where its opening shows no art, iron's too: no crop is right for a ring that shows none, and a circle
 * of no size over a picture drawn at no size has no finite answer.
 */
export function tokenRing(): TokenRing {
  const wanted = lookSource.defaultRing();
  const url = wanted && lookSource.pictureUrl(wanted.picture);
  return (url ? ringOver(wanted, url) : null) ?? ringOver(shownBuiltInRing(IRON_RING_ID)!, builtInRingPicture(IRON_RING_ID)!)!;
}
