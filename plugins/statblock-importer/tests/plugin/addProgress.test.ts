import { describe, expect, it } from 'vitest';
import { bookProvider } from '../../src/atlas/bookProvider';
import type { AtlasPendingBook } from '../../src/atlas/atlasBooks';
import { makeBook } from '../fixtures/pdf/makeBook';
import { diskWorld } from '../support/diskWorld';
import { vaultFile } from '../support/importerRig';

/** A PDF of `megabytes` MB: a small book with a comment after its end, which a reader passes over and a hash reads. */
async function largeBook(megabytes: number): Promise<Uint8Array> {
  const { bytes } = await makeBook();
  const tail = new TextEncoder().encode(`\n%${'x'.repeat(megabytes * 1024 * 1024)}\n`);
  const large = new Uint8Array(bytes.length + tail.length);
  large.set(bytes);
  large.set(tail, bytes.length);
  return large;
}

/** What Atlas's card of the add showed, each change once: its progress, and its cover's shape. */
async function cardOf(add: (world: Awaited<ReturnType<typeof diskWorld>>) => Promise<void>): Promise<Pick<AtlasPendingBook, 'progress' | 'aspect'>[]> {
  const world = await diskWorld();
  const provider = bookProvider(world.importer);
  const heard: Pick<AtlasPendingBook, 'progress' | 'aspect'>[] = [];
  provider.subscribe(() => {
    const card = provider.pending()[0];
    const last = heard[heard.length - 1];
    if (card && (card.progress !== last?.progress || card.aspect !== last.aspect)) heard.push({ progress: card.progress, aspect: card.aspect ?? null });
  });
  await add(world);
  return heard;
}

/** Whether the card's progress only grew once its add was under way. */
function rising(values: readonly (number | null)[]): boolean {
  const going = values.filter((value): value is number => value !== null);
  return going.every((value, index) => index === 0 || value > (going[index - 1] ?? 0));
}

describe('the card of a large PDF being added', () => {
  it('moves as its bytes are hashed, then shows it open with its cover\'s shape, then its cover drawn', async () => {
    const bytes = await largeBook(6);
    const card = await cardOf(async (world) => {
      world.write('Books/Large.pdf', bytes);
      await world.importer.addBook(vaultFile('Books/Large.pdf'), 'c1');
    });
    const hashing = card.filter((each) => each.progress !== null && each.progress > 0 && each.progress <= 0.75);
    expect(hashing.length).toBeGreaterThanOrEqual(5);
    expect(rising(card.map((each) => each.progress))).toBe(true);
    expect(card.slice(-2)).toEqual([{ progress: 0.85, aspect: expect.closeTo(612 / 792, 5) }, { progress: 0.95, aspect: expect.closeTo(612 / 792, 5) }]);
    expect(hashing.every((each) => each.aspect === null)).toBe(true);
  });

  it('from outside the vault moves as it is copied in, then as it is hashed', async () => {
    const bytes = await largeBook(6);
    const card = await cardOf(async (world) => {
      await world.importer.addBook(new File([bytes.slice()], 'Large.pdf', { type: 'application/pdf' }), 'c1');
    });
    expect(rising(card.map((each) => each.progress))).toBe(true);
    const progress = card.map((each) => each.progress ?? 0);
    expect([progress.filter((each) => each > 0 && each <= 0.4).length >= 5, progress.filter((each) => each > 0.4 && each <= 0.75).length >= 5]).toEqual([true, true]);
  });
});
