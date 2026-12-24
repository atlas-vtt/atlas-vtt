import { describe, expect, it } from 'vitest';
import { BUILT_IN_RING_IDS, builtInRing } from '../../src/app/tokenLooks/builtInRings';
import { measureRing } from '../../src/app/ringPanel/import/measureRing';
import { measureRingPicture } from '../../src/app/ringPanel/import/ringMeasurer';
import unevenUrl from '../fixtures/rings/uneven-frame.png';

/**
 * The opening finder on the built-in rings, decoded by the browser as an import decodes a picture: it finds what
 * `builtInRings.ts` holds, measured from the same pictures by `tokenRingOpening.gpu.test.ts`.
 */
const blobOf = async (url: string): Promise<Blob> => (await fetch(url)).blob();

describe('the opening finder on the built-in rings', () => {
  it.each(BUILT_IN_RING_IDS.map((id) => [id, builtInRing(id)!] as const))('finds the opening builtInRings.ts measured in %s', async (_, ring) => {
    const { found } = await measureRing({ picture: await blobOf(ring.picture) });
    expect(found).not.toBeNull();
    expect(Math.abs(found!.opening.x - ring.opening.x)).toBeLessThan(0.006);
    expect(Math.abs(found!.opening.y - ring.opening.y)).toBeLessThan(0.006);
    expect(Math.abs(found!.opening.radius - ring.opening.radius)).toBeLessThan(0.006);
    expect(found!.shape).toBeUndefined();
    // The band reaches the picture's edge: it fits the square as it is
    expect(found!.span).toBeGreaterThan(0.97);
    expect(found!.span).toBeLessThan(1.1);
  });

  it('runs off the main thread, in its worker, with the same answer', async () => {
    const ring = builtInRing('atlas:oak')!;
    const { found } = await measureRingPicture({ picture: await blobOf(ring.picture) });
    expect(Math.abs(found!.opening.radius - ring.opening.radius)).toBeLessThan(0.006);
  });

  it('gives a moving picture\'s still and cuts a sheet\'s ring out', async () => {
    const sheet = await blobOf(unevenUrl);
    const { still, found } = await measureRing({ picture: sheet, crop: { x: 0, y: 0, w: 256, h: 512 } });
    expect(still).toBeInstanceOf(Blob);
    const bitmap = await createImageBitmap(still!);
    expect([bitmap.width, bitmap.height]).toEqual([256, 512]);
    // Half a ring closes in no opening worth a token
    expect(found === null || found.opening.radius < 0.5).toBe(true);
  });
});
