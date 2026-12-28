import { describe, expect, it } from 'vitest';
import { parseRelayFrame } from '../../../../src/app/online/protocol/index.ts';

const welcome = (extra: object): string => JSON.stringify({ v: 1, t: 'welcome', role: 'player', id: 'p', key: 'k', gmOnline: true, ...extra });

describe('the badge in a player\'s welcome', () => {
  it('is kept where the relay names a known one, and left out where it names none or one this side does not know', () => {
    expect(parseRelayFrame(welcome({ badge: 'founder' }))).toEqual({ v: 1, t: 'welcome', role: 'player', id: 'p', key: 'k', gmOnline: true, badge: 'founder' });
    for (const badge of [undefined, 'staff', 'beta', 7, null]) {
      expect(parseRelayFrame(welcome({ badge }))).toEqual({ v: 1, t: 'welcome', role: 'player', id: 'p', key: 'k', gmOnline: true });
    }
  });
});
