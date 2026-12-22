import type { Viewport } from 'pixi-viewport';
import type { TokenEntity } from '../types';
import { computeTokenPixelSize } from './token-renderer/tokenSizing';
import { allowZoom } from './zoomRange';
import { animateViewport } from './animateViewport';

/** Focus at a readable CSS-pixel diameter, leaving context in small panes. */
export function focusToken(viewport: Viewport, token: Pick<TokenEntity, 'x' | 'y' | 'size'>, gridSize: number): void {
  const diameter = computeTokenPixelSize(gridSize, token.size || 1);
  const screenDiameter = Math.min(160, viewport.screenWidth / 3, viewport.screenHeight / 3);
  const scale = screenDiameter / diameter;
  if (!Number.isFinite(diameter) || diameter <= 0 || !Number.isFinite(scale) || scale <= 0) return;

  // The default limits cannot accommodate every map resolution.
  allowZoom(viewport, scale);

  animateViewport(viewport, {
    position: { x: token.x, y: token.y },
    scale,
    time: 400,
    ease: 'easeInOutCubic',
  });
}

/** The smallest a token is shown, in CSS pixels, when a click elsewhere brings it into view: its art still reads beside its controls. */
export const READABLE_TOKEN_PX = 40;

/** A glide across the screen takes longer the further it goes, within these bounds, so a short hop stays quick and a long one stays calm. */
const GLIDE_MIN_MS = 450;
const GLIDE_MAX_MS = 950;
const GLIDE_MS_PER_SCREEN = 600;
/** A token already this close to the middle (a share of the smaller side) is left where it is: no hop for a few pixels. */
const CENTRED_SHARE = 0.08;

/** Where a view looks: the world point in its middle, its zoom, and its screen in CSS pixels. */
export interface PanFrom {
  readonly center: { readonly x: number; readonly y: number };
  readonly scale: number;
  readonly screenWidth: number;
  readonly screenHeight: number;
}

/**
 * How a view that looks as `from` goes to `token`: at the zoom it has, zooming in only so far that
 * the token is shown `READABLE_TOKEN_PX` wide where it would be smaller, and for longer the further it
 * goes. Null where the token is in the middle at that zoom already.
 */
export function panOf(from: PanFrom, token: Pick<TokenEntity, 'x' | 'y' | 'size'>, gridSize: number): { readonly scale: number; readonly time: number } | null {
  const diameter = computeTokenPixelSize(gridSize, token.size || 1);
  const readable = Number.isFinite(diameter) && diameter > 0 ? READABLE_TOKEN_PX / diameter : from.scale;
  const scale = Math.max(from.scale, readable);
  // How far the token is from the middle, in screen pixels
  const distance = Math.hypot(token.x - from.center.x, token.y - from.center.y) * from.scale;
  const screen = Math.min(from.screenWidth, from.screenHeight);
  if (scale === from.scale && distance < screen * CENTRED_SHARE) return null;
  const reach = screen > 0 ? distance / screen : 1;
  return { scale, time: Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, GLIDE_MIN_MS + reach * GLIDE_MS_PER_SCREEN)) };
}

/** Brings `token` to the middle of the view (`panOf`). The camera glides, gentle at both ends (a sine). */
export function panToToken(viewport: Viewport, token: Pick<TokenEntity, 'x' | 'y' | 'size'>, gridSize: number): void {
  const { center, screenWidth, screenHeight } = viewport;
  const pan = panOf({ center, scale: viewport.scale.x, screenWidth, screenHeight }, token, gridSize);
  if (!pan) return;
  allowZoom(viewport, pan.scale);
  animateViewport(viewport, { position: { x: token.x, y: token.y }, ...pan, ease: 'easeInOutSine' });
}
