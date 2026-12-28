import { describe, expect, it } from 'vitest';
import { ByteGate } from '../../src/app/utils/byteGate';

/** Runs tasks of these sizes through a gate of 10 bytes and tells how many bytes were held at most, and the order they began in. */
async function through(sizes: readonly number[], failing: number | null = null): Promise<{ most: number; began: number[] }> {
  const gate = new ByteGate(10);
  let held = 0;
  let most = 0;
  const began: number[] = [];
  await Promise.allSettled(sizes.map((bytes, index) => gate.hold(bytes, async () => {
    began.push(index);
    most = Math.max(most, held += bytes);
    await new Promise((resolve) => setTimeout(resolve, 1));
    held -= bytes;
    if (index === failing) throw new Error('refused');
  })));
  return { most, began };
}

describe('ByteGate', () => {
  it('runs small ones side by side up to its limit, in the order they came', async () => {
    expect(await through([4, 4, 4, 4])).toEqual({ most: 8, began: [0, 1, 2, 3] });
  });

  it('runs one larger than the limit alone, and lets the rest in after it, a failed one too', async () => {
    expect(await through([3, 50, 3, 3], 1)).toEqual({ most: 50, began: [0, 1, 2, 3] });
  });
});
