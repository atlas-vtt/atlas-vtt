import { buildCircle, Circle, MeshGeometry } from 'pixi.js';
import type { LookBox } from '../../../tokenLooks/lookLayout';

type Polygon = number[];

/** `polygon` (x, y pairs, convex) cut by the half plane where `inside` holds, the edges met where `cross` says. */
function cut(polygon: Polygon, inside: (x: number, y: number) => boolean, cross: (ax: number, ay: number, bx: number, by: number) => [number, number]): Polygon {
  const out: Polygon = [];
  const count = polygon.length / 2;
  for (let i = 0; i < count; i++) {
    const [ax, ay] = [polygon[i * 2]!, polygon[i * 2 + 1]!];
    const j = (i + 1) % count;
    const [bx, by] = [polygon[j * 2]!, polygon[j * 2 + 1]!];
    const [aIn, bIn] = [inside(ax, ay), inside(bx, by)];
    if (aIn) out.push(ax, ay);
    if (aIn !== bIn) out.push(...cross(ax, ay, bx, by));
  }
  return out;
}

const atX = (x: number) => (ax: number, ay: number, bx: number, by: number): [number, number] => [x, ay + ((by - ay) * (x - ax)) / (bx - ax)];
const atY = (y: number) => (ax: number, ay: number, bx: number, by: number): [number, number] => [ax + ((bx - ax) * (y - ay)) / (by - ay), y];

/** `polygon` within `box`, and above `below` where it is given. */
function within(polygon: Polygon, box: LookBox, below?: number): Polygon {
  const right = box.x + box.width;
  const bottom = Math.min(box.y + box.height, below ?? Infinity);
  let out = cut(polygon, (x) => x >= box.x, atX(box.x));
  out = cut(out, (x) => x <= right, atX(right));
  out = cut(out, (_, y) => y >= box.y, atY(box.y));
  return cut(out, (_, y) => y <= bottom, atY(bottom));
}

/** A picture laid over `box`, drawn where `positions` (around the token's centre) lie: a fan from the first point. */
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
  const cutRing = within(ring, box);
  return fan(Float32Array.from(cutRing), box, fanIndices(cutRing.length / 2, false));
}

/** The picture laid over `box`, where it lies above `below` (the token's centre at 0); all of it without. */
export function boxGeometry(box: LookBox, below?: number): MeshGeometry {
  const corners: Polygon = [box.x, box.y, box.x + box.width, box.y, box.x + box.width, box.y + box.height, box.x, box.y + box.height];
  const shape = below === undefined ? corners : within(corners, box, below);
  return fan(Float32Array.from(shape), box, fanIndices(shape.length / 2, false));
}
