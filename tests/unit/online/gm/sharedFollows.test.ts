import { describe, expect, it } from 'vitest';
import { parseTokens } from '../../../../src/app/online/protocol/tokens.ts';
import { sharedTokens } from '../../../../src/app/online/gm/scenePicture.ts';
import type { ShownRollToken } from '../../../../src/app/services/playerRollSource';
import type { TokenEntity } from '../../../../src/app/types';
import { NO_TOKEN_RULES } from '../../../../src/app/online/gm/tokenUI.ts';
import { token } from './shareHarness.ts';

const alias = (id: string): string => id.charCodeAt(0).toString(16).repeat(12);

/** What players who see `shown` are told the cat follows, its leader being `leader`. */
function told(leader: string, shown: readonly string[], changes: Partial<TokenEntity> = {}, claim: 'taken' | null = 'taken'): unknown {
  const everyLevel = { cat: { ...token('cat', { x: 1 }), follows: leader }, mage: { ...token('mage', { x: 2 }), ...changes } };
  const tokens = sharedTokens({
    tokens: Object.fromEntries(Object.entries(everyLevel).filter(([, { level }]) => level === undefined)), everyLevel,
    shown: new Map(['cat', ...shown].map((id) => [id, { name: id, showRing: false } as unknown as ShownRollToken])),
    gridSize: 70, showNames: false, mapShowsNameplates: false, claimOf: () => claim, art: () => null, alias, rules: NO_TOKEN_RULES, badge: () => null,
  });
  // As the page reads it
  return parseTokens(JSON.parse(JSON.stringify(tokens)))?.find(({ id }) => id === alias('cat'))?.follows;
}

describe('whom players are told a token follows', () => {
  it('is the token itself where they see it', () => {
    expect(told('mage', ['mage'])).toBe(alias('mage'));
    expect(told('mage', ['mage'], {}, null)).toBeUndefined();
  });

  it('is only that there is one where they do not see it or it is on another level, so that it can be let go', () => {
    expect(told('mage', [])).toBe(true);
    expect(told('mage', [], { level: 'upper' })).toBe(true);
  });

  it('is nothing of a token hidden from them, nor of one that is gone', () => {
    expect(told('mage', [], { isHidden: true })).toBeUndefined();
    expect(told('ghost', [])).toBeUndefined();
  });
});
