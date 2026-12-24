import { buildCircle, Circle, MeshGeometry } from 'pixi.js';
import type { LookBox } from '../../../tokenLooks/lookLayout';
import { arcPieces, withinBox, type OverArc, type Polygon } from '../../../tokenLooks/overArc';

/** A picture laid over `box`, drawn where `positions` (around the token's centre) lie, as `indices` joins them. */
function fan(positions: Float32Array, box: LookBox, indices: Uint32Array): MeshGeometry {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const uvs = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 2) {
    uvs[i] = (positions[i]! - cx) / box.width + 0.5;
    uvs[i + 1] = (positions[i + 1]! - cy) / box.height + 0.5;
  }
  const geometry = new MeshGeometry({ positions, uvs, indices });
  geometry.batchMode = 'batch';
  return geometry;
}

function fanIndices(count: number, closed: boolean): Uint32Array {
  const triangles = closed ? count : count - 2;
  const indices = new Uint32Array(Math.max(0, triangles) * 3);
  for (let i = 0; i < triangles; i++) indices.set(closed ? [0, i + 1, ((i + 1) % count) + 1] : [0, i + 1, i + 2], i * 3);
  return indices;
}

/**
 * The disc of `radius` around the token's centre showing the picture laid over `box`: the circle as `Graphics.circle`
 * builds it (`buildCircle`), so its edge is the one a mask of the circle cut. Batched, where a mask is a stencil pass
 * that breaks PIXI's batch. Where the picture does not reach to the circle, only what it covers.
 */
export function discGeometry(radius: number, box: LookBox): MeshGeometry {
  const ring: Polygon = [];
  buildCircle.build(new Circle(0, 0, radius), ring);
  const covers = box.x <= -radius && box.y <= -radius && box.x + box.width >= radius && box.y + box.height >= radius;
  if (covers) {
    const positions = new Float32Array(ring.length + 2);
    positions.set(ring, 2);
    return fan(positions, box, fanIndices(ring.length / 2, true));
  }
  const cutRing = withinBox(ring, box);
  return fan(Float32Array.from(cutRing), box, fanIndices(cutRing.length / 2, false));
}

/** What the slice `arc` around the token's centre holds of the picture laid over `box`; null where that is nothing. */
export function arcGeometry(arc: OverArc, box: LookBox): MeshGeometry | null {
  const pieces = arcPieces(arc, box);
  if (pieces.length === 0) return null;
  const indices: number[] = [];
  let first = 0;
  for (const piece of pieces) {
    const count = piece.length / 2;
    for (const index of fanIndices(count, false)) indices.push(first + index);
    first += count;
  }
  return fan(Float32Array.from(pieces.flat()), box, Uint32Array.from(indices));
}

/** The whole picture laid over `box`. */
export function boxGeometry(box: LookBox): MeshGeometry {
  const corners: Polygon = [box.x, box.y, box.x + box.width, box.y, box.x + box.width, box.y + box.height, box.x, box.y + box.height];
  return fan(Float32Array.from(corners), box, fanIndices(4, false));
}
