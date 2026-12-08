/**
 * What the fog's canvas holds, and where on it a new picture of the fog can differ: only that part
 * is drawn anew, and the texture takes that part alone (`RectCanvasSource`), but for a hard-edged fog
 * without a stroke, which is drawn whole (`FogCanvasCompositor.compositeIn`). Whatever cannot be
 * placed counts as the whole.
 */
import type { FogOperation } from '../../types/fogTypes';
import { changedCanvasRect, changedFogBox, EVERYWHERE, operationsBox, unitedWorldBox, type CanvasRect, type FogCanvasFrame } from './fogChangedRect';

/** A picture of the fog drawn on its canvas. */
export interface DrawnFog {
  /** The committed fog drawn, and the map and level it is of. */
  readonly fog: Readonly<Record<string, FogOperation>>;
  readonly key: string | null;
  /** The stroke under way drawn over it, as its shapes; empty for none. */
  readonly stroke: readonly FogOperation[];
  readonly frame: FogCanvasFrame;
}

/** The shapes of a stroke as the canvas is given it: one operation, several, or none. */
export function strokeShapes(stroke: FogOperation | readonly FogOperation[] | undefined): readonly FogOperation[] {
  if (stroke === undefined) return [];
  return 'kind' in stroke ? [stroke] : stroke;
}

function sameArea(a: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null, b: typeof a): boolean {
  if (!a || !b) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** Whether two frames place every pixel of the canvas in the same place of the world, and blur it alike. */
function sameFrame(a: FogCanvasFrame, b: FogCanvasFrame): boolean {
  return sameArea(a.bounds, b.bounds) && sameArea(a.map, b.map) && a.scale === b.scale && a.width === b.width && a.height === b.height && a.reach === b.reach;
}

/**
 * Where on the canvas `next` may differ from `held`, the picture the canvas holds: around every
 * operation the two do not share and both strokes. The whole canvas where what it holds is not
 * known (null), or they are of another scene or frame; null where they cannot differ.
 */
export function changedOnCanvas(held: DrawnFog | null, next: DrawnFog): CanvasRect | null {
  const comparable = held && held.key === next.key && sameFrame(held.frame, next.frame);
  const box = comparable ? unitedWorldBox(changedFogBox(held.fog, next.fog), operationsBox(held.stroke), operationsBox(next.stroke)) : EVERYWHERE;
  return box && changedCanvasRect(box, next.frame);
}
