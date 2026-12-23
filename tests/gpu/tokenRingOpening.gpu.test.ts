import { describe, expect, it } from 'vitest';
import smallRingUrl from '../../src/app/assets/token-ring-small.webp';
import { BUILT_IN_RING_IDS, builtInRing } from '../../src/app/tokenLooks/builtInRings';

/** The ring images' opening measured from their pixels: where the band begins along rays from the centre, fitted by a circle. */

interface Fit {
  x: number;
  y: number;
  radius: number;
}

async function alphaOf(url: string): Promise<{ alpha: Uint8ClampedArray; side: number }> {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  bitmap.close();
  return { alpha: pixels.filter((_, index) => index % 4 === 3), side: canvas.width };
}

/** The circle through the band's inner edge, in fractions of the image's half side from its centre. */
async function openingOf(url: string): Promise<Fit> {
  const { alpha, side } = await alphaOf(url);
  const half = side / 2;
  const edge: [number, number][] = [];
  for (let degrees = 0; degrees < 360; degrees += 5) {
    const angle = (degrees * Math.PI) / 180;
    for (let r = 0; r < half; r += 0.25) {
      const x = half + Math.cos(angle) * r;
      const y = half + Math.sin(angle) * r;
      if ((alpha[Math.floor(y) * side + Math.floor(x)] ?? 0) >= 128) {
        edge.push([x, y]);
        break;
      }
    }
  }
  // Least squares for x² + y² = 2ax + 2by + c, solved by its normal equations.
  const sums = { xx: 0, xy: 0, yy: 0, x: 0, y: 0, n: edge.length, xz: 0, yz: 0, z: 0 };
  for (const [x, y] of edge) {
    const z = x * x + y * y;
    Object.assign(sums, { xx: sums.xx + x * x, xy: sums.xy + x * y, yy: sums.yy + y * y, x: sums.x + x, y: sums.y + y, xz: sums.xz + x * z, yz: sums.yz + y * z, z: sums.z + z });
  }
  const m = [[2 * sums.xx, 2 * sums.xy, sums.x], [2 * sums.xy, 2 * sums.yy, sums.y], [2 * sums.x, 2 * sums.y, sums.n]];
  const v = [sums.xz, sums.yz, sums.z];
  const det = (a: number[][]): number => a[0]![0]! * (a[1]![1]! * a[2]![2]! - a[1]![2]! * a[2]![1]!) - a[0]![1]! * (a[1]![0]! * a[2]![2]! - a[1]![2]! * a[2]![0]!) + a[0]![2]! * (a[1]![0]! * a[2]![1]! - a[1]![1]! * a[2]![0]!);
  const solve = (column: number): number => det(m.map((row, i) => row.map((value, j) => (j === column ? v[i]! : value)))) / det(m);
  const [a, b, c] = [solve(0), solve(1), solve(2)];
  return { x: (a - half) / half, y: (b - half) / half, radius: Math.sqrt(c + a * a + b * b) / half };
}

describe('the ring images\' opening', () => {
  const rings = BUILT_IN_RING_IDS.map((id) => builtInRing(id)!);
  const portrait = { ...rings[0]!, id: 'portrait', picture: smallRingUrl };

  it.each([...rings, portrait].map((ring): [string, typeof ring] => [ring.id, ring]))('is where builtInRings.ts says in the %s ring', async (_, { picture: url, opening }) => {
    const fit = await openingOf(url);

    expect(fit.x).toBeCloseTo(opening.x, 2);
    expect(Math.abs(fit.x)).toBeLessThan(0.006);
    expect(fit.y).toBeCloseTo(opening.y, 2);
    expect(fit.radius).toBeCloseTo(opening.radius, 2);
  });
});
