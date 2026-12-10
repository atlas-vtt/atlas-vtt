import { clamp } from '../utils/math';

/** The text height of a nameplate in token UI units: `normal` is the size it has always had. */
export const NAMEPLATE_SIZE = { min: 6, max: 36, normal: 8 } as const;

/** A nameplate size kept to whole units inside its range; anything missing or unusable is the normal size. */
export function clampNameplateSize(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return NAMEPLATE_SIZE.normal;
  return clamp(Math.round(value), NAMEPLATE_SIZE.min, NAMEPLATE_SIZE.max);
}

/**
 * The size a view draws a token's name at. A token's own size is relative to the scene's default,
 * so a view with a larger default keeps that token as much larger than the others; the GM view,
 * whose default is the scene's, shows the number as it was typed.
 */
export function viewNameplateSize(tokenSize: number | undefined, sceneDefault: number | undefined, viewDefault: number | undefined): number {
  const view = clampNameplateSize(viewDefault);
  if (tokenSize === undefined) return view;
  return clampNameplateSize(view * clampNameplateSize(tokenSize) / clampNameplateSize(sceneDefault));
}
