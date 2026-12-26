import { tokenCropPlacement } from '../packages/components/asset-manager/token-creator/cropMath';
import { builtInRingPicture, IRON_RING_ID, shownBuiltInRing } from '../tokenLooks/builtInRings';
import { layOutLook, type LookBox } from '../tokenLooks/lookLayout';
import { lookSource } from '../tokenLooks/lookSource';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../pixi/token-renderer/tokenSizing';
import type { PictureCircle, TokenRing } from './apiTypes';

/** The cell a medium token is measured on: the ring's share of a token barely changes with the grid's size. */
const CELL = 70;

/**
 * `libraryTokens.ring`: the ring of a medium token over a picture handed to `libraryTokens.create`, which crops the
 * middle of the picture (`convertTokenArt`'s crop, `tokenCropPlacement` at zoom 1) for art that `layOutLook` lays out
 * as the map draws it, the ring around that art. Its picture is the default ring's (iron where the default is none),
 * which the map draws around tokens without a choice.
 */
export function tokenRing(): TokenRing {
  const wanted = lookSource.defaultRing();
  const url = wanted && lookSource.pictureUrl(wanted.picture);
  // A ring whose picture is not there yet is drawn as iron: its opening and its picture alike.
  const ring = url ? wanted : shownBuiltInRing(IRON_RING_ID)!;
  const picture = url ?? builtInRingPicture(IRON_RING_ID)!;
  // A made token has no look of its own: it shows the art as such a token does, in the ring the map draws for it.
  const look = { ...lookSource.shownLook({ imagePath: '', showRing: true }), ring };
  const { parts } = layOutLook(look, { diameter: computeTokenPixelSize(CELL, 1), inset: computeTokenStrokeWidth(CELL) }, { width: 1, height: 1 });
  const box = (part: 'art' | 'ring'): LookBox => parts.find((laid) => laid.part === part)!.box;
  const art = box('art');
  const frame = box('ring');
  const pictureSide = art.width * tokenCropPlacement(1, { x: 0, y: 0 }).width;
  const circle = (x: number, y: number, radius: number): PictureCircle => Object.freeze({
    x: 0.5 + (x - art.x - art.width / 2) / pictureSide,
    y: 0.5 + (y - art.y - art.height / 2) / pictureSide,
    radius: radius / pictureSide,
  });
  // The ring's picture spans `frame`; its opening is measured in half the picture's width from the picture's centre.
  const half = frame.width / 2;
  const x = frame.x + half;
  const y = frame.y + frame.height / 2;
  return Object.freeze({
    opening: circle(x + ring.opening.x * half, y + ring.opening.y * half, ring.opening.radius * half),
    outer: circle(x, y, half),
    picture,
  });
}
