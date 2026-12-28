import { describe, expect, it } from 'vitest';
import type { Asset, TokenAsset } from '../../../src/app/services/AssetService';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { timeBound } from '../../helpers/timeBound';

const TOKENS = 5000;
const RUNS = 21;

/** A vault's index: 5,000 library tokens, every other one with a look, beside as many other records. */
function index(): Record<string, Asset> {
  const assets: Record<string, Asset> = {};
  for (let i = 0; i < TOKENS; i++) {
    assets[`t${i}`] = {
      id: `t${i}`, type: 'token', name: `Token ${i}`, imagePath: `atlas-vtt/collections/Fen/tokens/t${i}.webp`, tags: ['fen', 'beast'],
      collection: 'Fen', createdAt: i, modifiedAt: i, size: 1, statblockPath: `Monsters/t${i}.md`,
      ...(i % 2 === 0 && { look: { ring: 'atlas:oak', colour: '#aa0000', background: { colour: '#000000' } }, showRing: true }),
    } as TokenAsset;
    assets[`n${i}`] = { id: `n${i}`, type: 'note', name: `Note ${i}`, tags: [], collection: 'Fen', createdAt: i, modifiedAt: i } as unknown as Asset;
  }
  return assets;
}

/** The middle of the runs of `step`, in milliseconds. */
function middle(step: () => void): number {
  const times = Array.from({ length: RUNS }, () => {
    const start = performance.now();
    step();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return times[Math.floor(RUNS / 2)]!;
}

/**
 * What the GM's look resolver costs on every save of the index of a large vault: it reads the library
 * tokens as `AssetService.loadedTokenAssets` hands them over and works out which looks changed. Run alone
 * (`npm run test:perf`).
 */
describe('the looks of 5,000 library tokens, on every save of the index', () => {
  it('cost less than 5 ms where the save touched no look, as much where it touched one, and little more read first', () => {
    const assets = index();
    let emit = (): void => undefined;
    const loading = performance.now();
    const resolver = new TokenLookResolver({
      libraryTokens: () => Object.values(assets).filter((asset): asset is TokenAsset => asset.type === 'token'),
      onLibraryChange: (listener) => { emit = listener; return () => undefined; },
      ring: shownBuiltInRing,
      onRingsChange: () => () => undefined,
      defaultRing: () => 'atlas:iron',
      onDefaultRingChange: () => () => undefined,
      vaultUrl: () => null,
    });
    const loaded = performance.now() - loading;
    let touched = 0;
    resolver.onChange(() => touched++);

    const reading = middle(() => Object.values(assets).filter((asset) => asset.type === 'token'));
    const unrelated = middle(() => {
      assets.n1 = { ...assets.n1!, modifiedAt: Date.now() };
      emit();
    });
    expect(touched).toBe(0);
    let n = 0;
    const oneLook = middle(() => {
      assets.t2 = { ...(assets.t2 as TokenAsset), look: { ring: 'atlas:oak', colour: n++ % 2 ? '#aa0000' : '#00aa00' } };
      emit();
    });
    expect(touched).toBe(RUNS);
    console.log(`[perf] look resolver over ${TOKENS} library tokens: ${unrelated.toFixed(2)} ms per unrelated save, ${oneLook.toFixed(2)} ms per save of one look, of which ${reading.toFixed(2)} ms read the index; ${loaded.toFixed(2)} ms to read them first`);
    expect(unrelated).toBeLessThan(timeBound(5));
    expect(oneLook).toBeLessThan(timeBound(5));
    expect(loaded).toBeLessThan(timeBound(20));
  });
});
