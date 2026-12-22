import type { PlayerFrame, Size } from '../types/playerFrame';
import type { TvRotation } from '../services/tableTvSettings';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * A point of the player window (CSS pixels from its top left corner) as the players see it: from the
 * middle of their picture, right and down as the picture is turned on a table TV.
 */
export function fromPictureCentre(point: Point, window: Size, rotation: TvRotation): Point {
  const x = point.x - window.width / 2;
  const y = point.y - window.height / 2;
  if (rotation === 90) return { x: y, y: -x };
  if (rotation === 180) return { x: -x, y: -y };
  if (rotation === 270) return { x: -y, y: x };
  return { x, y };
}

/** Where on the map a point of the players' picture lies, given from the picture's middle. */
export function toWorld(fromCentre: Point, frame: Pick<PlayerFrame, 'centerX' | 'centerY' | 'scale'>): Point {
  return { x: frame.centerX + fromCentre.x / frame.scale, y: frame.centerY + fromCentre.y / frame.scale };
}
