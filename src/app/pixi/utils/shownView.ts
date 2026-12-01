import type { Box } from '../../vision/polygonBounds';

/** A viewport as the view reads it: the world it shows, in its own words; a plain container standing in for one cannot say. */
export interface Camera {
  getVisibleBounds?: () => { x: number; y: number; width: number; height: number };
}

/** How far a box grows on every side: a share of its own width and height, and world pixels. */
export interface Margin {
  readonly share?: number;
  readonly world?: number;
}

/**
 * What a view shows of the world, in world pixels: the GM's camera and, while the player window
 * shows the view live, what that frames. The world between the two is shown by neither.
 */
export interface ShownView {
  readonly camera: Box | null;
  readonly players: Box | null;
}

/** The world `camera` shows; null where it cannot say or shows nothing. */
export function cameraBox(camera: Camera): Box | null {
  if (typeof camera.getVisibleBounds !== 'function') return null;
  const { x, y, width, height } = camera.getVisibleBounds();
  return width > 0 && height > 0 ? { minX: x, minY: y, maxX: x + width, maxY: y + height } : null;
}

export function grownBox(box: Box, { share = 0, world = 0 }: Margin): Box {
  const growX = (box.maxX - box.minX) * share + world;
  const growY = (box.maxY - box.minY) * share + world;
  return { minX: box.minX - growX, minY: box.minY - growY, maxX: box.maxX + growX, maxY: box.maxY + growY };
}

/** Whether `a` and `b` share a point, their edges included. */
export function boxesMeet(a: Box, b: Box): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

/**
 * How far the drawn area of a view reaches past what is shown, as a share of the shown part's
 * width and height on every side. A pan or zoom inside it changes nothing that is drawn; one that
 * leaves it draws the area around the view anew. Drawing or leaving out an object rebuilds its
 * render group's list of instructions, so that must happen at such steps and never on every frame.
 */
export const CULL_MARGIN = 0.5;

/**
 * The smallest share of the drawn part's width and height the shown part may shrink to (zooming
 * in) before the drawn part is narrowed to it again: past it, much of what is drawn is off screen.
 */
const LOOSEST = 0.25;

/** Whether the drawn part `drawn` holds all of the shown part `shown`: nothing shown lies outside it. */
export function holds(drawn: Box | null, shown: Box | null): boolean {
  if (shown === null) return true;
  return drawn !== null && shown.minX >= drawn.minX && shown.minY >= drawn.minY && shown.maxX <= drawn.maxX && shown.maxY <= drawn.maxY;
}

/** Whether the shown part `shown` takes up enough of the drawn part `drawn` that not most of what is drawn lies off screen. */
export function fits(drawn: Box | null, shown: Box | null): boolean {
  if (drawn === null || shown === null) return drawn === shown;
  return shown.maxX - shown.minX >= LOOSEST * (drawn.maxX - drawn.minX) || shown.maxY - shown.minY >= LOOSEST * (drawn.maxY - drawn.minY);
}

/**
 * Whether the drawn part `drawn` still serves the shown part `shown`: it holds it, and not so
 * loosely that most of it lies off screen. Whatever draws only what a view shows asks this before
 * it draws anew, so a pan inside the drawn part changes nothing that is drawn.
 */
export function serves(drawn: Box | null, shown: Box | null): boolean {
  return holds(drawn, shown) && fits(drawn, shown);
}

/** Whether anything of `box` is shown: in the camera's part or in the player window's. */
export function viewSees(view: ShownView, box: Box): boolean {
  return (view.camera !== null && boxesMeet(view.camera, box)) || (view.players !== null && boxesMeet(view.players, box));
}
