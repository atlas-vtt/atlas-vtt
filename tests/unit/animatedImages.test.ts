import { describe, expect, it } from 'vitest';
import { isAnimatedImage, isAnimatedImageFile } from '../../src/app/imageProcessing/animatedImages';
import { animatedImageBytes, type AnimatedImageFixture } from '../fixtures/animatedImageFixtures';

const ANIMATED: readonly AnimatedImageFixture[] = ['gif', 'webp', 'apng'];
const STILL: readonly AnimatedImageFixture[] = ['stillGif', 'stillWebp', 'stillPng'];

/** The fixture GIF with a comment of `size` bytes before its first frame, as editors write credits. */
function gifWithComment(name: AnimatedImageFixture, size: number): ArrayBuffer {
  const gif = new Uint8Array(animatedImageBytes(name));
  const tableEnd = 13 + 3 * (1 << ((gif[10]! & 0x07) + 1));
  const blocks: number[] = [0x21, 0xfe];
  for (let left = size; left > 0; left -= 255) {
    const length = Math.min(255, left);
    blocks.push(length, ...new Array<number>(length).fill(0x41));
  }
  blocks.push(0);
  return new Uint8Array([...gif.subarray(0, tableEnd), ...blocks, ...gif.subarray(tableEnd)]).buffer;
}

describe('which images move', () => {
  it('reads an animated GIF, WebP and PNG from their headers, and a still of each as a still', () => {
    for (const name of ANIMATED) expect(isAnimatedImage(animatedImageBytes(name)), name).toBe(true);
    for (const name of STILL) expect(isAnimatedImage(animatedImageBytes(name)), name).toBe(false);
    expect(isAnimatedImage(new ArrayBuffer(0))).toBe(false);
  });

  it('counts a GIF\'s frames, so a still that carries a loop extension stays a still', () => {
    expect(new TextDecoder().decode(animatedImageBytes('stillGif'))).toContain('NETSCAPE2.0');
    expect(isAnimatedImage(animatedImageBytes('stillGif'))).toBe(false);
  });

  it('tells a file the same, reading the rest of a GIF whose frames start past its head', async () => {
    for (const name of [...ANIMATED, ...STILL]) {
      expect(await isAnimatedImageFile(new Blob([animatedImageBytes(name)])), name).toBe(ANIMATED.includes(name));
    }
    const credited = gifWithComment('gif', 100_000);
    expect(credited.byteLength).toBeGreaterThan(64 * 1024);
    expect(await isAnimatedImageFile(new Blob([credited]))).toBe(true);
    expect(await isAnimatedImageFile(new Blob([gifWithComment('stillGif', 100_000)]))).toBe(false);
  });
});
