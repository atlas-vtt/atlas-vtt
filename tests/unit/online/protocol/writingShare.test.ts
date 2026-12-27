import { describe, expect, it } from 'vitest';
import {
  addsReaders, commonShare, MAX_CAMPAIGN_PLAYERS, parseWritingShare, readsShare, shareKind, shareOf, unnamedPart, type WritingShare,
} from '../../../../src/app/online/protocol/index.ts';

const ANA = 'anaanaanaanaanaanaan';
const BEN = 'benbenbenbenbenbenbe';
const CY = 'cycycycycycycycycycy';
const DEE = 'deedeedeedeedeedeede';
const EVERY: readonly string[] = ['gm', ANA, BEN, CY, DEE];

/** The readers of a share among the table's: what every rule below must agree with. */
const readers = (share: WritingShare | null): string[] => EVERY.filter((reader) => readsShare(share, reader));
const SHARES: readonly (WritingShare | null)[] = [null, 'gm', 'all', shareOf([BEN]), shareOf(['gm', BEN]), shareOf([BEN, CY]), shareOf(['gm', CY, DEE])];

describe('a share of chosen readers', () => {
  it('has one form whatever order and repeats the readers come in: the GM alone is the GM, nobody is null', () => {
    expect(shareOf([CY, BEN, CY])).toEqual([BEN, CY]);
    expect(shareOf([BEN, 'gm'])).toEqual(shareOf(['gm', BEN]));
    expect(shareOf(['gm', 'gm'])).toBe('gm');
    expect(shareOf([])).toBeNull();
    expect(JSON.stringify(shareOf([DEE, 'gm', BEN]))).toBe(JSON.stringify(shareOf([BEN, DEE, 'gm'])));
  });

  it('is read from what is stored or sent in that form, and refused where anything of it does not read', () => {
    expect(parseWritingShare([CY, BEN, BEN])).toEqual([BEN, CY]);
    expect(parseWritingShare(['gm'])).toBe('gm');
    expect(parseWritingShare([])).toBeNull();
    expect(parseWritingShare(null)).toBeNull();
    expect(parseWritingShare('all')).toBe('all');
    for (const bad of [undefined, 'world', 'GM', ['all'], [BEN, 'all'], [BEN, 7], ['Ben'], [`${BEN}x`], { 0: BEN }, BEN]) expect(parseWritingShare(bad), JSON.stringify(bad)).toBeUndefined();
  });

  it('holds at most every player of a campaign and the GM', () => {
    const ids = Array.from({ length: MAX_CAMPAIGN_PLAYERS + 1 }, (_, at) => `${'a'.repeat(18)}${'abcdefghijklmnopqrstuvwxyz234567'[at % 32]}${'abc'[Math.floor(at / 32)]}`);
    expect(new Set(ids).size).toBe(MAX_CAMPAIGN_PLAYERS + 1);
    expect(parseWritingShare(['gm', ...ids.slice(0, MAX_CAMPAIGN_PLAYERS)])).toHaveLength(MAX_CAMPAIGN_PLAYERS + 1);
    expect(parseWritingShare(['gm', ...ids])).toBeUndefined();
  });

  it('is read by those it names, everyone under all, and nobody under none', () => {
    expect(readers(null)).toEqual([]);
    expect(readers('gm')).toEqual(['gm']);
    expect(readers('all')).toEqual(EVERY);
    expect(readers(shareOf(['gm', CY]))).toEqual(['gm', CY]);
    expect(readsShare(undefined, 'gm')).toBe(false);
    expect([null, 'gm', 'all', [BEN]].map((share) => shareKind(share as WritingShare | null))).toEqual(['me', 'gm', 'all', 'named']);
  });
});

describe('two shares', () => {
  it('add a reader wherever one lets somebody read the other does not', () => {
    for (const share of SHARES) {
      for (const held of SHARES) {
        const isWider = share === 'all' ? held !== 'all' : readers(share).some((reader) => !readers(held).includes(reader));
        expect(addsReaders(share, held), `${JSON.stringify(share)} over ${JSON.stringify(held)}`).toBe(isWider);
      }
    }
    // Under all players who join later read it too: no list of everyone there is as wide.
    expect(addsReaders('all', shareOf(EVERY))).toBe(true);
    expect(addsReaders(shareOf(EVERY), 'all')).toBe(false);
  });

  it('have in common exactly whom both let read, in the one form', () => {
    for (const a of SHARES) {
      for (const b of SHARES) {
        const common = commonShare(a, b);
        expect(common, `${JSON.stringify(a)} and ${JSON.stringify(b)}`).toEqual(a === 'all' ? b : b === 'all' ? a : shareOf(readers(a).filter((reader) => readers(b).includes(reader))));
        expect(addsReaders(common, a) || addsReaders(common, b)).toBe(false);
      }
    }
    expect(commonShare(shareOf([BEN]), shareOf([CY]))).toBeNull();
    expect(commonShare(shareOf(['gm', BEN]), shareOf(['gm', CY]))).toBe('gm');
  });

  it('give an older GM a share it knows that lets nobody read more: the GM where they read it, else nobody', () => {
    expect(unnamedPart(shareOf(['gm', BEN]))).toBe('gm');
    expect(unnamedPart(shareOf([BEN, CY]))).toBeNull();
    for (const share of [null, 'gm', 'all'] as const) expect(unnamedPart(share)).toBe(share);
  });
});
