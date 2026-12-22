import { fogCoversPolygon } from '../../../fog/fogCoversBox';
import type { FogCoverage } from '../../../fog/fogCoverage';
import { imageToWorld, imageWorldRect, worldToImage, type ImageSize, type MapStretch } from '../../../grid/mapStretch';
import type { Point } from '../../../types/visionTypes';
import type { MaskAlpha } from '../exploredMaskAlpha.ts';
import { lightShows, rememberedBy, type LitSight, type Remembered, type WorldMapLight, type WorldMapVeil } from './worldMapVeil.ts';

/** How many places along each side of a map are looked at where its light tells what shows. */
const LIT_PLACES = 64;
/** The side of the blocks of a memory's cells of which one remembered cell is looked at under fog. */
const MEMORY_BLOCK = 8;

/** Whether a memory holds anything explored; false for none. */
export const remembersAny = (memory: Remembered | null): boolean => memory?.remembered.alpha.some((share) => share > 0) === true;

/** Whether some player remembers exploring any of a floor they see as `sight` says. */
export const someoneExplored = (sight: LitSight): boolean => sight !== 'all' && ('party' in sight ? [sight.party] : [...sight.own.values()]).some(remembersAny);

/** Whether the viewer remembers any of a floor; false for one that keeps no memory. */
export const hasExplored = (veil: WorldMapVeil | undefined, viewer: string): boolean => veil?.memory !== undefined && remembersAny(rememberedBy(veil.memory, viewer));

/** Whether some remembered place of a memory over `world`, looked at block by block, passes `test`. */
function rememberedSome({ width, height, alpha }: MaskAlpha, world: ImageSize, test: (point: Point) => boolean): boolean {
  for (let top = 0; top < height; top += MEMORY_BLOCK) {
    for (let left = 0; left < width; left += MEMORY_BLOCK) {
      const cell = firstRemembered(alpha, width, left, top, Math.min(width, left + MEMORY_BLOCK), Math.min(height, top + MEMORY_BLOCK));
      if (cell !== null && test({ x: ((cell.x + 0.5) / width) * world.width, y: ((cell.y + 0.5) / height) * world.height })) return true;
    }
  }
  return false;
}

/** The first remembered cell of a block of a memory, or null for none. */
function firstRemembered(alpha: Uint8Array, width: number, left: number, top: number, right: number, bottom: number): Point | null {
  for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) if (alpha[y * width + x]! > 0) return { x, y };
  return null;
}

/** Whether a floor seen whole shows by its light at some place no fog covers: looked at in a grid over its image and where its lights stand. */
function litSome(light: WorldMapLight, covered: FogCoverage, image: ImageSize, stretch: MapStretch): boolean {
  const lit = lightShows(light);
  const shows = (point: Point): boolean => !covered.covers(point) && lit(point);
  if (light.lights.some(({ reach }) => liesOn(reach.origin, image, stretch) && shows(reach.origin))) return true;
  for (let row = 0; row < LIT_PLACES; row += 1) {
    for (let column = 0; column < LIT_PLACES; column += 1) {
      if (shows(imageToWorld({ x: ((column + 0.5) / LIT_PLACES) * image.width, y: ((row + 0.5) / LIT_PLACES) * image.height }, image, stretch))) return true;
    }
  }
  return false;
}

/** Whether a point of the world lies on the image. */
function liesOn(point: Point, image: ImageSize, stretch: MapStretch): boolean {
  const pixel = worldToImage(point, image, stretch);
  return pixel.x >= 0 && pixel.y >= 0 && pixel.x <= image.width && pixel.y <= image.height;
}

/** Whether a floor hides itself whole from the viewer by its veil alone, whatever its image: then its image is not asked for. */
export function hidesWhole(veil: WorldMapVeil | undefined, viewer: string): boolean {
  return veil !== undefined && (veil.covered === null || (veil.memory !== undefined && !hasExplored(veil, viewer)));
}

/**
 * Whether `viewer`'s view of a floor shows any of its image, drawn with `stretch`: some of it no fog
 * covers and, on a lit floor, is lit or theirs to remember at that same place. The margin beside an image
 * placed further in is none of it.
 */
export function showsAnything(veil: WorldMapVeil | undefined, image: ImageSize, stretch: MapStretch, viewer: string): boolean {
  if (veil === undefined) return true;
  if (veil.covered === null || hidesWhole(veil, viewer)) return false;
  const { covered } = veil;
  if (veil.memory !== undefined) {
    const { remembered } = rememberedBy(veil.memory, viewer)!;
    return rememberedSome(remembered, imageWorldRect(image, stretch), (point) => !covered.covers(point) && liesOn(point, image, stretch));
  }
  if (veil.light !== undefined) return litSome(veil.light, covered, image, stretch);
  const corners = [[0, 0], [image.width, 0], [image.width, image.height], [0, image.height]].map(([x, y]) => imageToWorld({ x: x!, y: y! }, image, stretch));
  return !fogCoversPolygon(corners, covered);
}
