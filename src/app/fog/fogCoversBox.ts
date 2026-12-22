import { subtractShapes } from '../lighting/polygonClip';
import { MAX_Q, Q_SCALE, type QShape } from '../types/shapeTypes';
import type { Point } from '../types/visionTypes';
import type { FogCoverage } from './fogCoverage';

/** A rectangle of the map, in world pixels. */
export interface FogBox { minX: number; minY: number; maxX: number; maxY: number }

const toQ = (value: number): number => Math.max(-MAX_Q, Math.min(MAX_Q, Math.round(value * Q_SCALE)));

/** Whether fog covers all of a box (with a hole anywhere in it, it does not). */
export function fogCoversBox(box: FogBox, fog: FogCoverage): boolean {
  const { minX, minY, maxX, maxY } = box;
  return fogCoversPolygon([{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }], fog);
}

/** Whether fog covers all of a polygon, its corners in order around it. */
export function fogCoversPolygon(corners: readonly Point[], fog: FogCoverage): boolean {
  if (fog.shape.length === 0) return false;
  const polygon: QShape = [corners.flatMap(({ x, y }) => [toQ(x), toQ(y)])];
  return subtractShapes(polygon, fog.shape).length === 0;
}
