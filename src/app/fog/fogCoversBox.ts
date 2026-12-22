import { subtractShapes } from '../lighting/polygonClip';
import { MAX_Q, Q_SCALE, type QShape } from '../types/shapeTypes';
import type { FogCoverage } from './fogCoverage';

/** A rectangle of the map, in world pixels. */
export interface FogBox { minX: number; minY: number; maxX: number; maxY: number }

const toQ = (value: number): number => Math.max(-MAX_Q, Math.min(MAX_Q, Math.round(value * Q_SCALE)));

/** Whether fog covers all of a box (with a hole anywhere in it, it does not). */
export function fogCoversBox(box: FogBox, fog: FogCoverage): boolean {
  if (fog.shape.length === 0) return false;
  const [x0, y0, x1, y1] = [toQ(box.minX), toQ(box.minY), toQ(box.maxX), toQ(box.maxY)];
  const rect: QShape = [[x0, y0, x1, y0, x1, y1, x0, y1]];
  return subtractShapes(rect, fog.shape).length === 0;
}
