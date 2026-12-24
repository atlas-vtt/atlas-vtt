import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SharedToken } from '../../../../../src/app/online/protocol/index.ts';
import { sha256Hex } from '../../../../../src/app/online/gm/assetServe.ts';
import type { AssetStoring } from '../../../../../src/app/online/gm/assets/assetUses.ts';
import { LONGEST_READ_MS } from '../../../../../src/app/online/gm/looks/playerLooks.ts';
import type { SeatSource } from '../../../../../src/app/online/gm/seatSource.ts';
import { TOKEN_INTERVAL_MS } from '../../../../../src/app/online/gm/TokenShare.ts';
import type { TokenEntity } from '../../../../../src/app/types';
import { fakeStoring } from '../fakeStoring.ts';
import { lookRig, ownRing, RINGS, type LookRig } from '../lookRig.ts';
import { sceneState, shareHarness, token, tokenLists, type ShareHarness } from '../shareHarness.ts';

/** What players are told of a token while the pictures of its next look or art are read: the last ones, whole. */

const FILES = ['maps/cave.webp', 'art/a.webp', 'art/b.webp', 'art/next.webp', `${RINGS}/Wings.webp`, `${RINGS}/Claws.webp`];
const IMAGES = new Map(FILES.map((path, index): [string, Uint8Array<ArrayBuffer>] => [path, new Uint8Array([index, 7, 7])]));
const WINGS = ownRing('wings', 'Wings.webp');
const CLAWS = ownRing('claws', 'Claws.webp');
const winged = (changes: Partial<TokenEntity> = {}): TokenEntity => token('a', { look: { ring: WINGS.id }, ringColor: '#ff0000', ...changes });
const clawed = (changes: Partial<TokenEntity> = {}): TokenEntity => winged({ look: { ring: CLAWS.id }, ringColor: '#00ff00', ...changes });

const withTokens = (...tokens: TokenEntity[]): ReturnType<typeof sceneState> =>
  sceneState({ objects: { ...sceneState().objects, tokens: Object.fromEntries(tokens.map((entry) => [entry.id, entry])) } });

/** A table over a store that keeps the files named in `slow` waiting until the test answers for them. */
interface SlowTable extends ShareHarness {
  /** Every file read from now on waits. */
  readonly slow: Set<string>;
  answer(path: string, kept: boolean): Promise<void>;
  show(...tokens: TokenEntity[]): Promise<void>;
  /** The token players know as the first of the first list, in the last list; undefined once it is not in it. */
  told(): SharedToken | undefined;
}

async function started(seats?: SeatSource): Promise<SlowTable> {
  const store = fakeStoring();
  const slow = new Set<string>();
  const waiting = new Map<string, (kept: boolean) => void>();
  const stored: AssetStoring = {
    ...store,
    refOf: async (bytes, mime, use, path) => {
      const kept = path === undefined || !slow.has(path) || await new Promise<boolean>((resolve) => waiting.set(path, resolve));
      return kept ? store.refOf(bytes, mime, use, path) : null;
    },
  };
  const initial = withTokens(winged());
  const table = shareHarness(initial, IMAGES, seats, undefined, stored);
  table.share.start();
  await table.set(initial);
  await table.advance(TOKEN_INTERVAL_MS);
  const alias = tokenLists(table.sent).at(-1)?.tokens[0]?.id;
  return Object.assign(table, {
    slow,
    answer: async (path: string, kept: boolean) => {
      waiting.get(path)?.(kept);
      await table.advance(TOKEN_INTERVAL_MS);
      await table.advance(TOKEN_INTERVAL_MS);
    },
    show: async (...tokens: TokenEntity[]) => {
      await table.set(withTokens(...tokens));
      await table.advance(TOKEN_INTERVAL_MS);
    },
    told: () => tokenLists(table.sent).at(-1)?.tokens.find(({ id }) => id === alias),
  });
}

const hashOf = (path: string): Promise<string> => sha256Hex(IMAGES.get(path)!);
const list = (table: SlowTable): ReturnType<typeof tokenLists>[number] => tokenLists(table.sent).at(-1)!;
/** The hash of the ring `told` wears in the last list; null for Atlas's own. */
const ringOf = (table: SlowTable): string | null => {
  const { looks, rings } = list(table);
  return rings?.[looks?.[table.told()?.look ?? '']?.ring ?? '']?.picture.hash ?? null;
};

let rig: LookRig;
beforeEach(() => {
  rig = lookRig();
  for (const ring of [WINGS, CLAWS]) rig.rings.set(ring.id, ring);
});
afterEach(() => rig.uninstall());

describe('a token whose next look is being read', () => {
  it('is told in its last look and colour until the next is read, and moves meanwhile', async () => {
    const table = await started();
    const before = table.told()!;
    table.slow.add(`${RINGS}/Claws.webp`);
    await table.show(clawed({ x: 240 }));
    expect(table.told()).toEqual({ ...before, x: 240 });
    expect(ringOf(table)).toBe(await hashOf(`${RINGS}/Wings.webp`));
    await table.answer(`${RINGS}/Claws.webp`, true);
    expect(ringOf(table)).toBe(await hashOf(`${RINGS}/Claws.webp`));
    expect(table.told()).toMatchObject({ x: 240, ring: { colour: '#00ff00' } });
    // No list in between told it bare.
    expect(tokenLists(table.sent).slice(1).every(({ tokens }) => tokens[0]?.look !== undefined)).toBe(true);
  });

  it('is told in its last art too, look and art changing together, its ring as large as the token is now', async () => {
    const table = await started();
    const before = table.told()!;
    table.slow.add('art/next.webp');
    await table.show(clawed({ imagePath: 'art/next.webp', size: 2 }));
    const { art, look, ring, size } = table.told()!;
    expect({ art, look }).toEqual({ art: before.art, look: before.look });
    expect(ring?.colour).toBe('#ff0000');
    expect(ring!.size).toBeGreaterThan(size);
    await table.answer('art/next.webp', true);
    expect(table.told()?.art?.hash).toBe(await hashOf('art/next.webp'));
    expect(ringOf(table)).toBe(await hashOf(`${RINGS}/Claws.webp`));
  });

  it('is told without a look or art at once where it has none now, by a list that says so', async () => {
    const table = await started();
    await table.show(winged({ look: { ring: null } }));
    expect(table.told()).toMatchObject({ ring: null });
    expect(table.told()?.look).toBeUndefined();
    expect(list(table).keeps).toBe(true);
    const { imagePath: _gone, ...bare } = winged();
    await table.show(bare as TokenEntity);
    expect(table.told()?.art).toBeNull();
    expect(table.told()?.look).toBeDefined();
  });

  it('ends in the last of several, whichever is read first', async () => {
    const table = await started();
    table.slow.add(`${RINGS}/Claws.webp`);
    await table.show(clawed());
    await table.show(winged({ look: { ring: 'atlas:oak' } }));
    expect(list(table).looks?.[table.told()?.look ?? '']).toEqual({ ring: 'atlas:oak' });
    await table.answer(`${RINGS}/Claws.webp`, true);
    expect(list(table).looks?.[table.told()?.look ?? '']).toEqual({ ring: 'atlas:oak' });
  });

  it('is told as far as it can be where a picture cannot be read', async () => {
    const table = await started();
    table.slow.add(`${RINGS}/Claws.webp`);
    await table.show(clawed());
    await table.answer(`${RINGS}/Claws.webp`, false);
    expect(ringOf(table)).toBeNull();
    expect(table.told()).toMatchObject({ ring: { colour: '#00ff00' } });
  });

  it('is told so too where a read never ends, counted from the first change', async () => {
    const table = await started();
    for (const path of [`${RINGS}/Claws.webp`, 'art/next.webp']) table.slow.add(path);
    await table.show(clawed());
    await table.advance(LONGEST_READ_MS / 2);
    await table.show(clawed({ imagePath: 'art/next.webp' }));
    expect(ringOf(table)).not.toBeNull();
    await table.advance(LONGEST_READ_MS / 2);
    expect(table.told()?.look).toBeUndefined();
    expect(table.told()?.art).toBeNull();
  });
});

describe('nothing is kept of a token', () => {
  /** `away` takes the token from players, `back` shows it to them again with its next look still being read. */
  const goneAndBack = async (table: SlowTable, away: () => Promise<void>): Promise<void> => {
    table.slow.add(`${RINGS}/Claws.webp`);
    await table.show(clawed());
    expect(table.told()?.look).toBeDefined();
    await away();
    await table.show(clawed());
    expect(table.told()?.look).toBeUndefined();
    expect(list(table).rings).toBeUndefined();
  };

  it('the GM hid', async () => {
    const table = await started();
    await goneAndBack(table, async () => {
      await table.show(clawed({ isHidden: true }));
      expect(table.told()).toBeUndefined();
      // Nothing of what it wore stays in the table.
      expect([list(table).looks, list(table).rings]).toEqual([undefined, undefined]);
    });
  });

  it('the GM deleted', async () => {
    const table = await started();
    await goneAndBack(table, () => table.show());
  });

  it('of another scene', async () => {
    const table = await started();
    table.slow.add(`${RINGS}/Claws.webp`);
    await table.set(sceneState({ mapPath: 'Scenes/Other.atlasmap', objects: { ...sceneState().objects, tokens: { a: clawed() } } }));
    await table.advance(TOKEN_INTERVAL_MS);
    expect(list(table).tokens).toHaveLength(1);
    expect(list(table).tokens[0]?.look).toBeUndefined();
    expect(list(table).rings).toBeUndefined();
  });

  it('that has another owner', async () => {
    let owner: string | undefined = 'ana';
    const table = await started({ onlinePlayers: () => [], ownerOf: () => owner, claimOf: () => 'taken' });
    table.slow.add(`${RINGS}/Claws.webp`);
    await table.show(clawed());
    expect(table.told()?.look).toBeDefined();
    owner = 'ben';
    await table.show(clawed({ x: 150 }));
    expect(table.told()?.look).toBeUndefined();
  });
});
