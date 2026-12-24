// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { CAMPAIGN, CHARACTERS_PATH } from '../helpers/partyDevice';
import { closeTables, table } from '../helpers/readingsEvening';
import { CAVE, COLLECTION, hurt, settle, SYSTEM, TOWER, type ReadingsTable } from '../helpers/readingsTable';

afterEach(closeTables);

const BRAM = { resources: { hp: { current: 5, max: 30, reading: 'drains:hp' } } };
const charactersOf = (at: ReadingsTable): unknown => (JSON.parse(at.vault.files.get(CHARACTERS_PATH)!) as { characters: unknown }).characters;
const STRESS_KEPT = { current: 3, max: 6 };

/** Ayla unhurt, in a scene whose collection reads all as the campaign does: she shows it by the rules in force at once, and the campaign takes what it lacks as it starts. */
const fresh = { ...hurt('ayla', 'pc-ayla'), resources: { hp: { current: 20, max: 20 }, stress: { current: 6, max: 6 } } };

describe('two scenes open as the table starts', () => {
  it('change nothing of what the campaign keeps, where the first has a resource it lacks and the second is empty', async () => {
    const kept = { 'pc-ayla': { resources: { hp: { current: 12, max: 20, reading: 'drains:hp' } }, readings: { hp: { 'drains:hitpoint': { current: 28, max: 31 } } } }, 'pc-bram': BRAM };
    const at = await table(kept);
    at.editCollection(SYSTEM);
    const cave = at.open(CAVE, [fresh]);
    at.open(TOWER, []);
    at.play.play(CAMPAIGN);
    await settle();
    await at.sync.flush();
    expect(cave.token('ayla')?.resources).toMatchObject({ hp: { current: 12, max: 20 }, stress: { current: 6, max: 6 } });
    expect(charactersOf(at)).toMatchObject(kept);
  });

  it('both take the numbers of an Atlas before 0.25', async () => {
    const at = await table({ 'pc-ayla': { resources: { hp: { current: 12, max: 20 } } }, 'pc-bram': { resources: { hp: { current: 5, max: 30 } } } });
    at.editCollection(SYSTEM);
    const scenes = [CAVE, TOWER].map((path) => at.open(path, [fresh]));
    at.play.play(CAMPAIGN);
    await settle();
    await at.sync.flush();
    for (const scene of scenes) expect(scene.token('ayla')?.resources?.hp).toEqual({ current: 12, max: 20 });
    expect(charactersOf(at)).toMatchObject({ 'pc-ayla': { resources: { hp: { current: 12, max: 20, reading: 'drains:hp' } } }, 'pc-bram': BRAM });
  });

  it('take the file as another Atlas left it meanwhile, whatever they remember of the table before', async () => {
    const at = await table({ 'pc-bram': { resources: { hp: { current: 30, max: 30, reading: 'drains:hp' } } } });
    at.editCollection(SYSTEM);
    const scenes = [CAVE, TOWER].map((path) => at.open(path, [fresh]));
    at.play.play(CAMPAIGN);
    await settle();
    await at.sync.flush();
    at.play.stop();
    scenes[0]!.store.getState().updateToken('ayla', { resources: { ...scenes[0]!.token('ayla')!.resources, stress: { current: 2, max: 6 } } });
    // The other Atlas does without Bram's hit points and Ayla's stress, which the first scene then has to give
    const file = { format: 1, campaignId: CAMPAIGN, characters: { 'pc-ayla': { resources: { hp: { current: 3, max: 20 } } } } };
    await at.synced({ [CHARACTERS_PATH]: JSON.stringify(file) });
    at.play.play(CAMPAIGN);
    await settle();
    await at.sync.flush();
    for (const scene of scenes) expect(scene.token('ayla')?.resources?.hp).toEqual({ current: 3, max: 20 });
    expect(charactersOf(at)).toMatchObject({ 'pc-ayla': { resources: { hp: { current: 3, max: 20 }, stress: { current: 2, max: 6 } } } });
    expect(charactersOf(at)).not.toHaveProperty('pc-bram');
  });
});

describe('a saved change of the collection\'s own resources', () => {
  const [hp, stress] = COLLECTION as [typeof COLLECTION[number], typeof COLLECTION[number]];

  it('shows a character the number the campaign keeps by the new field, and keeps the one before', async () => {
    const at = await table({ 'pc-ayla': { resources: { hp: { current: 28, max: 31, reading: 'drains:hitpoint' } }, readings: { hp: { 'drains:althp': { current: 40, max: 50 } } } } });
    at.service.update(CAMPAIGN, { system: undefined });
    const scenes = [CAVE, TOWER].map((path) => at.open(path, [hurt('ayla', 'pc-ayla'), hurt('orc', 'goblin')]));
    at.play.play(CAMPAIGN);
    await settle();
    at.editCollection([{ ...hp, field: 'alt_hp' }, stress]);
    await settle();
    await at.sync.flush();
    for (const scene of scenes) {
      expect(scene.token('ayla')?.resources?.hp).toEqual({ current: 40, max: 50 });
      expect(scene.token('orc')?.resources?.hp).toEqual({ current: 28, max: 50 });
      expect(scene.filed('orc').otherReadings).toEqual({ hp: { 'drains:hitpoint': { current: 28, max: 31 } } });
    }
    expect(at.kept()).toMatchObject({ resources: { hp: { current: 28, max: 31, reading: 'drains:hitpoint' } }, readings: { hp: { 'drains:althp': { current: 40, max: 50 } } } });
    at.editCollection([hp, stress]);
    await settle();
    for (const scene of scenes) for (const id of ['ayla', 'orc']) expect(scene.token(id)?.resources?.hp).toEqual({ current: 28, max: 31 });
  });

  it.each([
    ['full', 31, 0], ['spent', 0, 31], ['hurt', 28, 3],
  ])('that turns the way of counting round leaves a %s creature %i of 31 as it was, and back', async (_how, drains, fills) => {
    const at = await table();
    const cave = at.open(CAVE, ['ayla', 'orc'].map((id) => ({ ...hurt(id, id === 'ayla' ? 'pc-ayla' : 'goblin'), resources: { hp: { current: drains, max: 31 }, stress: STRESS_KEPT } })));
    await settle();
    at.editCollection([{ ...hp, direction: 'fills' }, stress]);
    await settle();
    for (const id of ['ayla', 'orc']) expect(cave.token(id)?.resources).toEqual({ hp: { current: fills, max: 31 }, stress: STRESS_KEPT });
    at.editCollection([hp, stress]);
    await settle();
    for (const id of ['ayla', 'orc']) expect(cave.token(id)?.resources?.hp).toEqual({ current: drains, max: 31 });
  });

  it('is heard while the campaign\'s system applies: a character goes on sharing, and goes home by it', async () => {
    const at = await table();
    at.editCollection([SYSTEM[0]!, stress]);
    const scenes = [CAVE, TOWER].map((path) => at.open(path, [{ ...hurt('ayla', 'pc-ayla'), resources: { hp: { current: 15, max: 20 }, stress: STRESS_KEPT } }]));
    at.play.play(CAMPAIGN);
    await settle();
    at.editCollection([hp, stress]);
    await settle();
    at.setHp(scenes[0]!.store, 'ayla', 7);
    expect(scenes[1]!.token('ayla')?.resources?.hp).toEqual({ current: 7, max: 20 });
    at.play.stop();
    await settle();
    // As hurt as the scene had her when the collection changed: 15, of the new field's 31
    for (const scene of scenes) expect(scene.token('ayla')?.resources?.hp).toEqual({ current: 15, max: 31 });
  });
});

describe('hit points the collection reads from hit_points and the campaign from hp', () => {
  const collection = [{ ...COLLECTION[0]!, field: 'hit_points' }, COLLECTION[1]!];
  const hurtTokens = [hurt('ayla', 'pc-ayla'), hurt('orc', 'goblin')];

  it('are one number of a creature whose statblock has one of them: nobody heals as the table starts or closes', async () => {
    const at = await table();
    await at.editNote({ hp: 31 });
    at.editCollection(collection);
    const cave = at.open(CAVE, hurtTokens);
    at.play.play(CAMPAIGN);
    await settle();
    for (const id of ['ayla', 'orc']) {
      expect(cave.token(id)?.resources?.hp).toEqual({ current: 28, max: 31 });
      expect(cave.filed(id)).toMatchObject({ hp: { current: 28, max: 31 } });
      expect(cave.filed(id).otherReadings).not.toHaveProperty('hp');
      at.setHp(cave.store, id, 9);
    }
    at.play.stop();
    await settle();
    for (const id of ['ayla', 'orc']) expect(cave.token(id)?.resources?.hp).toEqual({ current: 9, max: 31 });
    await at.sync.flush();
    expect(at.kept()).toMatchObject({ resources: { hp: { current: 9, max: 31 } } });
    expect(at.kept()?.readings?.hp).toBeUndefined();
  });

  it('are two where the statblock has both, also for a character the campaign has met by one of them alone', async () => {
    const at = await table({ 'pc-ayla': { resources: { hp: { current: 0, max: 20, reading: 'drains:hp' } } } });
    await at.editNote({ hit_points: 31 });
    at.editCollection(collection);
    at.service.useCollectionRules(CAMPAIGN, true);
    const cave = at.open(CAVE, hurtTokens);
    at.play.play(CAMPAIGN);
    await settle();
    for (const id of ['ayla', 'orc']) expect(cave.token(id)?.resources?.hp).toEqual({ current: 28, max: 31 });
    at.service.useCollectionRules(CAMPAIGN, false);
    await settle();
    expect(cave.token('ayla')?.resources?.hp).toEqual({ current: 0, max: 20 });
    expect(cave.token('orc')?.resources?.hp).toEqual({ current: 20, max: 20 });
    at.play.stop();
    await settle();
    for (const id of ['ayla', 'orc']) expect(cave.token(id)?.resources?.hp).toEqual({ current: 28, max: 31 });
  });
});
