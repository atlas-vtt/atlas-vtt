import { describe, expect, it } from 'vitest';
import { RefsByPath } from '../../../../src/app/online/gm/artRefs.ts';
import type { AssetRef } from '../../../../src/app/online/protocol/index.ts';

const ref = (digit: string): AssetRef => ({ hash: digit.repeat(64), size: 1, mime: 'image/webp', id: digit.repeat(64) });

/** Reads a test answers by hand, in any order, each with what the file held when it began. */
function reads(): { readonly refOf: (path: string) => Promise<AssetRef | null>; answer(index: number, value: AssetRef | null): Promise<void> } {
  const pending: ((value: AssetRef | null) => void)[] = [];
  return {
    refOf: () => new Promise((resolve) => pending.push(resolve)),
    answer: async (index, value) => {
      pending[index]?.(value);
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('references by vault path', () => {
  it('tell that a read ended, also where nothing came of it', async () => {
    const read = reads();
    let told = 0;
    const refs = new RefsByPath(read.refOf, () => (told += 1));
    expect(refs.get('a.webp')).toBeNull();
    expect(refs.pending('a.webp')).toBe(true);
    await read.answer(0, null);
    expect(refs.pending('a.webp')).toBe(false);
    expect(told).toBe(1);
  });

  it('read a path again whose file changed, and take no answer of a read from before the change', async () => {
    const read = reads();
    const stamps = new Map([['a.webp', 'one']]);
    const refs = new RefsByPath(read.refOf, () => undefined, (path) => stamps.get(path) ?? null);
    refs.get('a.webp');
    expect(refs.stale()).toBe(false);
    stamps.set('a.webp', 'two');
    expect(refs.stale()).toBe(true);
    refs.get('a.webp');
    // The read begun before the change ends first: it changes nothing.
    await read.answer(0, ref('a'));
    expect(refs.pending('a.webp')).toBe(true);
    await read.answer(1, ref('b'));
    expect(refs.get('a.webp')).toEqual(ref('b'));
    expect(refs.stale()).toBe(false);
  });
});
