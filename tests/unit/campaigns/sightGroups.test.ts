import { describe, expect, it } from 'vitest';
import { readPlayers, withoutPlayer, withPlayer, withPlayerFields, type StoredPlayers } from '../../../src/app/campaigns/players/playersFile';
import { seesWith, withSeenTogether } from '../../../src/app/campaigns/players/sightGroups';

const [ANA, BEN, CARA, DAN] = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(20)) as [string, string, string, string];
const NAMES: Readonly<Record<string, string>> = { [ANA]: 'Ana', [BEN]: 'Ben', [CARA]: 'Cara', [DAN]: 'Dan' };

const file = (groups: Readonly<Record<string, unknown>> = {}): StoredPlayers => ({
  id: 'c1', campaignId: 'c1',
  players: Object.fromEntries(Object.entries(NAMES).map(([id, name], index) => [id, { name, code: String(100000 + index), characters: [], ...(id in groups && { sightGroup: groups[id] }) }])),
});
/** Who each player sees with, as the file is read. */
const together = (stored: StoredPlayers): Record<string, string> => {
  const players = readPlayers(stored);
  return Object.fromEntries(players.map(({ id, name }) => [name, seesWith(players, id).map((other) => other.name).join(' ')]));
};

describe('players who see together', () => {
  it('see alone until the GM pairs them', () => {
    expect(together(file())).toEqual({ Ana: '', Ben: '', Cara: '', Dan: '' });
  });

  it('see with everyone already in the group they join, and leave the group they were in', () => {
    let stored = withSeenTogether(file(), ANA, BEN, true);
    stored = withSeenTogether(stored, CARA, DAN, true);
    expect(together(stored)).toEqual({ Ana: 'Ben', Ben: 'Ana', Cara: 'Dan', Dan: 'Cara' });
    stored = withSeenTogether(stored, ANA, CARA, true);
    expect(together(stored)).toEqual({ Ana: 'Ben Cara', Ben: 'Ana Cara', Cara: 'Ana Ben', Dan: '' });
  });

  it('take in one who saw alone, whoever\'s menu the GM pairs them from', () => {
    const pair = withSeenTogether(file(), ANA, BEN, true);
    const all = { Ana: 'Ben Cara', Ben: 'Ana Cara', Cara: 'Ana Ben', Dan: '' };
    expect(together(withSeenTogether(pair, CARA, ANA, true))).toEqual(all);
    expect(together(withSeenTogether(pair, ANA, CARA, true))).toEqual(all);
  });

  it('leave nobody in a group of one once the other player is gone', () => {
    const stored = withoutPlayer(withSeenTogether(file(), ANA, BEN, true), ANA);
    expect(readPlayers(stored).map(({ name, sightGroup }) => [name, sightGroup])).toEqual([['Ben', undefined], ['Cara', undefined], ['Dan', undefined]]);
  });

  it('leave nobody in a group of one, whose number is free again', () => {
    let stored = withSeenTogether(withSeenTogether(file(), ANA, BEN, true), ANA, BEN, false);
    expect(readPlayers(stored).every(({ sightGroup }) => sightGroup === undefined)).toBe(true);
    stored = withSeenTogether(stored, CARA, DAN, true);
    expect(readPlayers(stored).map(({ sightGroup }) => sightGroup)).toEqual([undefined, undefined, 1, 1]);
  });

  it('stay together when their file is written for something else, and are nobody\'s where the file is damaged', () => {
    const stored = withSeenTogether(file(), ANA, BEN, true);
    const [ana] = readPlayers(stored);
    expect(together(withPlayerFields(withPlayer(stored, { ...ana!, characters: ['x'] }), BEN, { name: 'Benno' }))).toMatchObject({ Ana: 'Benno', Benno: 'Ana' });
    expect(together(file({ [ANA]: 'one', [BEN]: 1.5, [CARA]: -1, [DAN]: 1e9 }))).toEqual({ Ana: '', Ben: '', Cara: '', Dan: '' });
    expect(withSeenTogether(stored, ANA, 'nobody', true)).toBe(stored);
  });
});
