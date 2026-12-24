// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { readingOf, type ResourceRules } from '../../src/app/resources/collectionResources';
import { atHome } from '../../src/app/resources/otherReadings';
import type { ResourceHolder } from '../../src/app/resources/resourceTypes';
import { followedToken, readAlike } from '../../src/app/resources/rulesFollowing';
import { syncedReadings } from '../../src/app/resources/statblockResourceSync';
import { HP } from '../mocks/resourceFixtures';
import { CAMPAIGN } from '../helpers/partyDevice';
import { closeTables, describeEvenings, Evening, table } from '../helpers/readingsEvening';
import { CAVE, hurt, KEEP, settle, TOWER } from '../helpers/readingsTable';

afterEach(closeTables);

describeEvenings('on one device');

describe('an undo across the table\'s close', () => {
  it('is taken back on a monster by an undo after the table closed; a character\'s is in the campaign\'s file by then', async () => {
    const evening = await Evening.begun({ creatures: ['orc'] });
    for (const step of ['the table starts', 'the bar', 'the table closes', 'an undo', 'the table starts']) await evening.take(step);
    expect(evening.scenes[0]!.token('ayla')?.resources?.hp).toEqual({ current: 12, max: 20 });
  });

  it('starts anew on a monster whose death before the table is undone', async () => {
    const at = await table();
    const cave = at.open(CAVE, [hurt('orc', 'goblin')]);
    at.setHp(cave.store, 'orc', 0);
    at.play.play(CAMPAIGN);
    await settle();
    expect(cave.token('orc')?.resources?.hp).toEqual({ current: 0, max: 20 });
    at.undo(cave);
    await settle();
    expect(cave.token('orc')?.resources?.hp).toEqual({ current: 20, max: 20 });
    expect(cave.filed('orc').hp).toEqual({ current: 28, max: 31 });
  });
});

describe('the party\'s values, by reading', () => {
  it('keep the campaign\'s own where every Atlas looks, and the collection\'s beside it once it was played', async () => {
    const at = await table();
    const cave = at.open(CAVE, [hurt('ayla', 'pc-ayla')]);
    at.play.play(CAMPAIGN);
    await settle();
    at.setHp(cave.store, 'ayla', 12);
    at.service.useCollectionRules(CAMPAIGN, true);
    await settle();
    at.setHp(cave.store, 'ayla', 17);
    await at.sync.flush();
    expect(at.kept()).toMatchObject({
      resources: { hp: { current: 12, max: 20, reading: 'drains:hp' } },
      readings: { hp: { 'drains:hitpoint': { current: 17, max: 31 } } },
    });
    // A scene that never heard of either has both
    const tower = at.open(TOWER, [hurt('ayla', 'pc-ayla')]);
    await settle();
    expect(tower.token('ayla')?.resources?.hp).toEqual({ current: 17, max: 31 });
    at.service.useCollectionRules(CAMPAIGN, false);
    await settle();
    expect(tower.token('ayla')?.resources?.hp).toEqual({ current: 12, max: 20 });
  });

  it('take a number an earlier Atlas kept as the campaign\'s, never as the collection\'s', async () => {
    const at = await table({ 'pc-ayla': { resources: { hp: { current: 12, max: 20 } } } });
    at.service.useCollectionRules(CAMPAIGN, true);
    const cave = at.open(CAVE, [hurt('ayla', 'pc-ayla')]);
    at.play.play(CAMPAIGN);
    await settle();
    expect(cave.token('ayla')?.resources?.hp).toEqual({ current: 28, max: 31 });
    at.service.useCollectionRules(CAMPAIGN, false);
    await settle();
    expect(cave.token('ayla')?.resources?.hp).toEqual({ current: 12, max: 20 });
    at.play.stop();
    await settle();
    expect(cave.token('ayla')?.resources?.hp).toEqual({ current: 28, max: 31 });
  });

  it('are read and set without a scene by the rules that apply', async () => {
    const at = await table();
    const cave = at.open(CAVE, [hurt('ayla', 'pc-ayla')]);
    at.play.play(CAMPAIGN);
    await settle();
    at.sync.setValue(CAMPAIGN, 'pc-ayla', 'hp', { current: 15, max: 20 });
    expect(cave.token('ayla')?.resources?.hp).toEqual({ current: 15, max: 20 });
    at.service.useCollectionRules(CAMPAIGN, true);
    await settle();
    expect(at.sync.value(CAMPAIGN, 'pc-ayla', 'hp')).toEqual({ current: 28, max: 31 });
    at.sync.setValue(CAMPAIGN, 'pc-ayla', 'hp', { current: 30, max: 31 });
    expect(cave.token('ayla')?.resources?.hp).toEqual({ current: 30, max: 31 });
    at.service.useCollectionRules(CAMPAIGN, false);
    await settle();
    expect(at.sync.value(CAMPAIGN, 'pc-ayla', 'hp')).toEqual({ current: 15, max: 20 });
    expect(cave.token('ayla')?.resources?.hp).toEqual({ current: 15, max: 20 });
  });
});

describe('one field under two names', () => {
  it('is told by the statblock for hp and hit_points: one unless it has both', () => {
    const names = ['drains:hp', 'drains:hitpoints'] as const;
    expect(readAlike({ hp: 20 }, ...names)).toBe(true);
    expect(readAlike({ 'Hit Points': 20 }, ...names)).toBe(true);
    expect(readAlike({ hp: 20, hit_points: 31 }, ...names)).toBe(false);
    expect(readAlike({ hp: 20 }, 'drains:hp', 'fills:hitpoints')).toBe(false);
    expect(readAlike({ hp: 20 }, 'drains:hp', 'drains:health')).toBe(false);
  });

  it('has one value, but hp and health are two, as a statblock may hold both', () => {
    expect(readingOf({ field: 'Hit Points', direction: 'drains' })).toBe(readingOf({ field: 'hit_points', direction: 'drains' }));
    expect(readingOf({ field: 'health', direction: 'drains' })).not.toBe(readingOf({ field: 'hp', direction: 'drains' }));
    expect(readingOf({ field: 'Max Stress', direction: 'fills' })).toBe(readingOf({ field: 'max_stress', direction: 'fills' }));
    expect(readingOf({ field: 'hp', direction: 'fills' })).not.toBe(readingOf({ field: 'hp', direction: 'drains' }));
  });
});

describe('a number no rules track, as an earlier Atlas left one of the campaign\'s in a scene', () => {
  const rules: ResourceRules = { collection: [], campaign: [HP], plays: 'campaign', known: true };
  const met = (current: number): object => followedToken({ statblockPath: 'Orc.md', resources: { hp: { current, max: 20 } } }, rules, { fields: { hp: 20 } }).token;

  it('is put aside for the campaign\'s own, which starts full, or spent where that one is', () => {
    expect(met(7)).toMatchObject({ resources: { hp: { current: 20, max: 20 } }, otherReadings: { hp: { untracked: { current: 7, max: 20 } } } });
    expect(met(0)).toMatchObject({ resources: { hp: { current: 0, max: 20 } } });
  });
});

describe('a statblock that holds both hp and health', () => {
  const rules: ResourceRules = { collection: [{ ...HP, field: 'health' }], campaign: [HP], plays: 'campaign', known: true };
  const fields = { hp: 20, health: 31 };

  it('gives each rule set its own, and an edit of the note cuts neither by the other', () => {
    const { token } = followedToken({ statblockPath: 'Both.md', resources: { hp: { current: 28, max: 31 } } }, rules, { fields });
    expect(token).toMatchObject({ resources: { hp: { current: 20, max: 20 } }, otherReadings: { hp: { 'drains:health': { current: 28, max: 31 } } } });
    expect(syncedReadings(token, { ...fields, hp: 9 })).toEqual({ hp: { 'drains:health': { current: 28, max: 31 } } });
  });
});

describe('a collection that reads hp beside a campaign that reads hit_points', () => {
  const rules: ResourceRules = { collection: [HP], campaign: [{ ...HP, field: 'hit_points' }], plays: 'campaign', known: true };
  type Bar = { readonly current: number; readonly max: number } | undefined;
  /** A creature with `bar` that comes to the table, is hurt to `left` there, goes to its map's file, and comes to the table again. */
  const evening = (fields: Readonly<Record<string, unknown>>, bar: Bar, left: number | null, emptyFields: readonly string[] = []): { readonly came: Bar; readonly filed: ResourceHolder; readonly again: Bar } => {
    const follow = (token: ResourceHolder): ResourceHolder => followedToken({ ...token, statblockPath: 'Orc.md' }, rules, { fields, emptyFields }).token;
    const came = follow(bar ? { resources: { hp: bar } } : {});
    const shown = came.resources?.hp;
    const { resources, otherReadings } = atHome(left === null || !shown ? came : { ...came, resources: { hp: { ...shown, current: left } } });
    return { came: shown, filed: { resources, otherReadings }, again: follow({ resources, otherReadings }).resources?.hp };
  };

  it('has one value of a creature whose statblock has one of the two', () => {
    expect(evening({ hp: 20 }, { current: 15, max: 20 }, 5)).toEqual({ came: { current: 15, max: 20 }, filed: { resources: { hp: { current: 5, max: 20 } } }, again: { current: 5, max: 20 } });
  });

  it('keeps the damage by one field where the creature had no number by the other yet', () => {
    const { came, filed, again } = evening({ hp: 20, hit_points: 44 }, undefined, 30);
    expect([came, again]).toEqual([{ current: 44, max: 44 }, { current: 30, max: 44 }]);
    expect(filed.resources?.hp).toBeUndefined();
  });

  it.each([['the campaign\'s field is empty', { hp: 20, hit_points: '' }, ['hit_points']], ['it is empty and nobody says so', { hp: 20, hit_points: '' }, []]])('gives nothing of the collection\'s number away where %s', (_what, fields, empty) => {
    const { came, filed } = evening(fields, { current: 15, max: 20 }, null, empty);
    expect(came).toBeUndefined();
    expect(filed.resources).toEqual({ hp: { current: 15, max: 20 } });
  });
});

describe('a map whose collection the asset index does not know yet', () => {
  it('starts nothing the stand-in for its rules reads', () => {
    const token = { statblockPath: 'Troll.md', resources: { stamina: { current: 15, max: 30 } } };
    const standIn: ResourceRules = { collection: [HP], campaign: null, plays: 'collection', known: false };
    expect(followedToken(token, standIn, { fields: { stamina: 30, hp: 10 } })).toEqual({ token, wantsStatblock: false });
  });
});

describe('a table that comes back before the asset index is read', () => {
  it('waits with every value until the scene\'s collection is known', async () => {
    const at = await table();
    at.indexRead(false);
    at.play.play(CAMPAIGN);
    const cave = at.open(CAVE, [hurt('ayla', 'pc-ayla'), hurt('orc', 'goblin')]);
    await settle();
    at.indexRead(true);
    await settle();
    for (const id of ['ayla', 'orc']) {
      expect(cave.token(id)?.resources?.hp).toEqual({ current: 20, max: 20 });
      expect(cave.filed(id).hp).toEqual({ current: 28, max: 31 });
    }
  });

  it('keeps nothing of a character under a reading that only stood in for its collection\'s', async () => {
    const at = await table();
    at.service.update(CAMPAIGN, { system: undefined });
    at.indexRead(false);
    at.play.play(CAMPAIGN);
    at.open(CAVE, [hurt('ayla', 'pc-ayla')]);
    await settle();
    await at.vaultNow();
    expect(at.kept()).toBeUndefined();
    at.indexRead(true);
    at.sync.charactersChanged();
    await at.vaultNow();
    expect(at.kept()).toMatchObject({ resources: { hp: { current: 28, max: 31, reading: 'drains:hitpoint' } } });
  });
});

describe('a token that joins a scene', () => {
  it('without a statblock starts at the maximum it has, and its own value waits at home', async () => {
    const at = await table();
    const { statblockPath: _none, ...chest } = hurt('orc', 'goblin') as never as Record<string, unknown>;
    const cave = at.open(CAVE, [chest as never]);
    at.play.play(CAMPAIGN);
    await settle();
    expect(cave.token('orc')?.resources).toEqual({ hp: { current: 31, max: 31 }, stress: { current: 6, max: 6 } });
    at.play.stop();
    await settle();
    expect(cave.token('orc')?.resources).toEqual({ hp: { current: 28, max: 31 }, stress: { current: 2, max: 6 } });
  });

  it('copied in play keeps what it shows where the collection reads as the campaign does', async () => {
    const at = await table();
    const cave = at.open(CAVE, [hurt('orc', 'goblin')]);
    const keep = at.open(KEEP, []);
    at.play.play(CAMPAIGN);
    await settle();
    at.setHp(cave.store, 'orc', 12);
    await at.copy(cave, 'orc');
    const pasted = await at.paste(keep);
    await settle();
    expect(keep.token(pasted)?.resources?.hp).toEqual({ current: 12, max: 20 });
    at.play.stop();
    await settle();
    expect(keep.token(pasted)?.resources?.hp).toEqual({ current: 12, max: 20 });
    expect(keep.filed(pasted).hp).toEqual({ current: 12, max: 20 });
  });

  it('reads one statblock in play, and nothing is looked at while no table runs', async () => {
    const at = await table();
    const cave = at.open(CAVE, Array.from({ length: 50 }, (_, index) => ({ ...hurt(`orc-${index}`, 'goblin'), statblockPath: `Orcs/${index}.md` }) as never));
    await settle();
    at.statblockReads.mockClear();
    cave.store.getState().addTokens([{ ...hurt('late', 'goblin'), statblockPath: 'Orcs/late.md' } as never]);
    await settle();
    expect(at.statblockReads).not.toHaveBeenCalled();
    at.play.play(CAMPAIGN);
    await settle();
    at.statblockReads.mockClear();
    cave.store.getState().addTokens([{ ...hurt('new', 'goblin'), statblockPath: 'Orcs/late.md' } as never]);
    await settle();
    expect(at.statblockReads.mock.calls).toEqual([['Orcs/late.md']]);
  });
});
