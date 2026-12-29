import type { LookBox, LookClip } from '../../../../tokenLooks/lookLayout';
import type { ArtAlphaMask } from './bodyTexture';

/** Inputs that decide how wide a 3D token's tight convex hull must reach. */
export interface HullParts {
  readonly radius: number;
  readonly artBox: LookBox;
  readonly artMask: ArtAlphaMask | null;
  readonly backBox: LookBox | null;
  readonly ring: { readonly box: LookBox; readonly clear: boolean } | null;
  readonly clip: LookClip;
  readonly over: { readonly at: number; readonly width: number; readonly painted: boolean } | null;
}

/** Octagon enclosing the visible parts of a 3D token, before parallax and shadow growth in the vertex shader. */
export interface TightHull {
  readonly box: LookBox;
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

/** Extra degrees around the overflow arc so soft slice edges (`freed`, `freedAbout`) never clip on the hull. */
const ARC_PAD_DEG = 8;

/**
 * Tight octagon enclosing the token's visible parts: the ring, the clip, and only the opaque cells of the art that lie
 * inside the overflow arc (when ringed). Trims transparent art margins and clipped-off art outside the overflow slice.
 */
export function tightHullOf({ radius, artBox, artMask, backBox, ring, clip, over }: HullParts): TightHull {
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  let [sPP, sMP, sPM, sMM] = [-Infinity, -Infinity, -Infinity, -Infinity];

  const addBounds = (x0: number, y0: number, x1: number, y1: number): void => {
    if (x0 < minX) minX = x0;
    if (x1 > maxX) maxX = x1;
    if (y0 < minY) minY = y0;
    if (y1 > maxY) maxY = y1;
    if (x1 + y1 > sPP) sPP = x1 + y1;
    if (-x0 + y1 > sMP) sMP = -x0 + y1;
    if (x1 - y0 > sPM) sPM = x1 - y0;
    if (-x0 - y0 > sMM) sMM = -x0 - y0;
  };
  const addRect = (b: LookBox): void => addBounds(b.x, b.y, b.x + b.width, b.y + b.height);
  const addCircle = (cx: number, cy: number, r: number): void => {
    const d = Math.SQRT2 * r;
    if (cx - r < minX) minX = cx - r;
    if (cx + r > maxX) maxX = cx + r;
    if (cy - r < minY) minY = cy - r;
    if (cy + r > maxY) maxY = cy + r;
    if (cx + cy + d > sPP) sPP = cx + cy + d;
    if (-cx + cy + d > sMP) sMP = -cx + cy + d;
    if (cx - cy + d > sPM) sPM = cx - cy + d;
    if (-cx - cy + d > sMM) sMM = -cx - cy + d;
  };

  if (ring) {
    addCircle(0, 0, radius);
    if (ring.clear) addCircle(ring.box.x + ring.box.width / 2, ring.box.y + ring.box.height / 2, Math.max(ring.box.width, ring.box.height) / 2);
    else addRect(ring.box);
    if (clip) {
      if ('radius' in clip) addCircle(0, 0, clip.radius);
      else addRect(clip.box);
    }
  } else if (backBox) {
    addRect(backBox);
  }

  if (over || !ring) {
    if (artMask) {
      const { width, height, bits } = artMask;
      const [cw, ch] = [artBox.width / width, artBox.height / height];
      const [ax0, ay0, ax1, ay1] = [artBox.x, artBox.y, artBox.x + artBox.width, artBox.y + artBox.height];
      const clipArc = ring !== null && over !== null && !over.painted && over.width < 359;
      const arcRad = clipArc ? (over.at * Math.PI) / 180 : 0;
      const [dirX, dirY] = [Math.sin(arcRad), -Math.cos(arcRad)];
      const halfArc = clipArc ? ((over.width * 0.5 + ARC_PAD_DEG) * Math.PI) / 180 : Math.PI;
      const cellR = Math.hypot(cw, ch) * 1.5;
      for (let w = 0; w < bits.length; w++) {
        let word = bits[w]!;
        while (word !== 0) {
          const lsb = word & -word;
          const idx = (w << 5) + 31 - Math.clz32(lsb);
          word ^= lsb;
          const ix = idx % width;
          const iy = (idx - ix) / width;
          const x0 = Math.max(ax0, ax0 + (ix - 1) * cw);
          const x1 = Math.min(ax1, ax0 + (ix + 2) * cw);
          const y0 = Math.max(ay0, ay0 + (iy - 1) * ch);
          const y1 = Math.min(ay1, ay0 + (iy + 2) * ch);
          if (clipArc) {
            const [cx, cy] = [0.5 * (x0 + x1), 0.5 * (y0 + y1)];
            const dist = Math.hypot(cx, cy);
            if (dist > radius) {
              const limit = halfArc + Math.asin(Math.min(1, cellR / dist));
              if (limit < Math.PI && (cx * dirX + cy * dirY) / dist < Math.cos(limit)) continue;
            }
          }
          addBounds(x0, y0, x1, y1);
        }
      }
    } else {
      addRect(artBox);
    }
  }

  if (!Number.isFinite(minX)) addRect(artBox);

  const box: LookBox = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  const [x0, y0, x1, y1] = [box.x, box.y, box.x + box.width, box.y + box.height];
  // Longer cuts of two corners would cross, and the pixels between them be drawn twice.
  const longest = Math.min(box.width, box.height) / 2;
  const corners: readonly [number, number, number, number, number][] = [
    [x0, y0, 0, 0, sMM], [x1, y0, 1, 0, sPM], [x1, y1, 1, 1, sPP], [x0, y1, 0, 1, sMP],
  ];
  const pos: number[] = [];
  const uv: number[] = [];
  for (const [cx, cy, u, v, support] of corners) {
    const [sx, sy] = [u * 2 - 1, v * 2 - 1];
    const cut = Math.min(longest, Math.max(0, sx * cx + sy * cy - support));
    if (cut > 1e-3) {
      // Ordered clockwise around the perimeter.
      const first = sx * sy > 0 ? [cx, cy - sy * cut] : [cx - sx * cut, cy];
      const second = sx * sy > 0 ? [cx - sx * cut, cy] : [cx, cy - sy * cut];
      pos.push(first[0]!, first[1]!, second[0]!, second[1]!);
      uv.push(u, v, u, v);
    } else {
      pos.push(cx, cy);
      uv.push(u, v);
    }
  }
  const n = pos.length / 2;
  const indices = new Uint32Array((n - 2) * 3);
  for (let i = 0; i < n - 2; i++) indices.set([0, i + 1, i + 2], i * 3);
  return { box, positions: new Float32Array(pos), uvs: new Float32Array(uv), indices };
}

/**
 * Cuts a circular hole of `innerRadius` around the origin out of `hull` so the map-shadow mesh skips rasterizing pixels
 * guaranteed to be covered by an opaque opening. Returns a solid copy when `innerRadius` does not sit strictly inside `hull`.
 */
export function annulusOf(hull: TightHull, innerRadius: number): { positions: Float32Array; uvs: Float32Array; indices: Uint32Array } {
  const n = hull.positions.length / 2;
  const { x, y, width, height } = hull.box;
  const clearance = Math.min(-x, x + width, -y, y + height);
  if (innerRadius <= 0 || n < 3 || clearance <= innerRadius * 1.02) {
    return { positions: new Float32Array(hull.positions), uvs: new Float32Array(hull.uvs), indices: new Uint32Array(hull.indices) };
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const [ax, ay] = [hull.positions[i * 2]!, hull.positions[i * 2 + 1]!];
    const [bx, by] = [hull.positions[next * 2]!, hull.positions[next * 2 + 1]!];
    const edgeLen = Math.hypot(bx - ax, by - ay);
    if (edgeLen < 1e-6 || Math.abs(ax * by - ay * bx) / edgeLen <= innerRadius * 1.02) {
      return { positions: new Float32Array(hull.positions), uvs: new Float32Array(hull.uvs), indices: new Uint32Array(hull.indices) };
    }
  }
  const positions = new Float32Array(n * 4);
  const uvs = new Float32Array(n * 4);
  positions.set(hull.positions, 0);
  uvs.set(hull.uvs, 0);
  for (let i = 0; i < n; i++) {
    const [ox, oy] = [hull.positions[i * 2]!, hull.positions[i * 2 + 1]!];
    const scale = innerRadius / Math.hypot(ox, oy);
    positions[(n + i) * 2] = ox * scale;
    positions[(n + i) * 2 + 1] = oy * scale;
    // Negative UV marks inner vertices so the shadow vertex shader leaves them unexpanded.
    uvs[(n + i) * 2] = -1;
    uvs[(n + i) * 2 + 1] = -1;
  }
  const indices = new Uint32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    indices.set([i, next, n + next, i, n + next, n + i], i * 6);
  }
  return { positions, uvs, indices };
}
