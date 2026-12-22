// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readingOf } from '../../src/app/resources/collectionResources';
import { heldValue } from '../../src/app/resources/otherReadings';
import { defeatedResources, isSpent, resourceUpdate, restedResources, spentValue, startingValue } from '../../src/app/resources/resourceValues';
import type { HeldValue, Reading, ResourceDefinition } from '../../src/app/resources/resourceTypes';
import { selectionResourceUpdates } from '../../src/app/resources/selectionResourceChange';
import { CAMPAIGN } from '../helpers/partyDevice';
import { CAVE, COLLECTION, hurt, KEEP, OTHER_SYSTEM, readingsTable, reopened, settle, SYSTEM, TOWER, type OpenScene, type ReadingsTable } from '../helpers/readingsTable';

const MAXIMA: Record<string, number> = { hp: 20, hit_point: 31, alt_hp: 50, stress: 6 };

/** What a creature holds of one resource, by reading, and how it shows it. */
interface Held {
  values: Partial<Record<Reading, HeldValue>>;
  shown: ResourceDefinition;
}

/** The rule everything is judged by: a reading has its own value; the first time it is full, or spent where the creature is. */
function judged(held: Held, by: ResourceDefinition): HeldValue {
  const spent = isSpent(held.shown, held.values[readingOf(held.shown)]!);
  held.shown = by;
  return (held.values[readingOf(by)] ??= (spent ? spentValue : startingValue)(by, MAXIMA[by.field]!));
}

/** One evening at the table with a player character (`ayla`) and a monster (`orc`), and what the rule says they hold. */
class Evening {
  readonly scenes: OpenScene[];
  /** The tokens that must agree with the rule, by scene. */
  private readonly tokens = new Map<OpenScene, string[]>();
  private readonly held: Record<string, Held> = {
    hp: { values: { 'drains:hitpoint': { current: 28, max: 31 } }, shown: COLLECTION[0]! },
    stress: { values: { 'fills:stress': { current: 2, max: 6 } }, shown: COLLECTION[1]! },
  };
  private readonly undone: [string, Reading, HeldValue][][] = [];

  constructor(readonly table: ReadingsTable, private readonly creatures: readonly string[] = ['ayla', 'orc']) {
    const cave = table.open(CAVE, [hurt('ayla', 'pc-ayla'), hurt('orc', 'goblin')]);
    this.scenes = [cave];
    this.tokens.set(cave, [...creatures]);
  }

  private get now(): HeldValue {
    return this.held.hp!.values[readingOf(this.held.hp!.shown)]!;
  }

  /** Sets what the rule says a resource holds by the reading in force, and remembers it for an undo. */
  private expectNow(next: Partial<Record<'hp' | 'stress', HeldValue>>): void {
    this.undone.push(Object.entries(next).map(([key, value]) => {
      const held = this.held[key]!;
      const reading = readingOf(held.shown);
      const before = held.values[reading]!;
      held.values[reading] = value;
      return [key, reading, before];
    }));
  }

  private edit(change: (token: NonNullable<ReturnType<OpenScene['token']>>) => object): void {
    const { store } = this.scenes[0]!;
    const { tokens } = store.getState().objects;
    store.getState().updateTokens(['ayla', 'orc'].map((id) => ({ id, changes: change(tokens[id]!) })));
  }

  readonly steps: Record<string, () => void | Promise<void>> = {
    'the table starts': () => this.table.play.play(CAMPAIGN),
    'the table closes': () => this.table.play.stop(),
    'Collection': () => this.table.service.useCollectionRules(CAMPAIGN, true),
    'Campaign': () => this.table.service.useCollectionRules(CAMPAIGN, false),
    'the system reads other hit points': () => this.table.service.update(CAMPAIGN, { system: { resources: [...OTHER_SYSTEM] } }),
    'the system reads as before': () => this.table.service.update(CAMPAIGN, { system: { resources: [...SYSTEM] } }),
    'the campaign loses its system': () => this.table.service.update(CAMPAIGN, { system: undefined }),
    'the bar': () => {
      const { max } = this.now;
      this.edit((token) => ({ resources: { ...resourceUpdate(token, 'hp', { current: 12, max }, false).resources, stress: { current: 4, max: 6 } } }));
      this.expectNow({ hp: { ...this.now, current: 12 }, stress: { current: 4, max: 6 } });
    },
    'damage to several': () => {
      const { store } = this.scenes[0]!;
      store.getState().updateTokens(selectionResourceUpdates(store.getState().objects.tokens, ['ayla', 'orc'], this.table.definitions(), 'hp', -5));
      this.expectNow({ hp: { ...this.now, current: this.now.current - 5 } });
    },
    'a kill': () => {
      this.edit((token) => ({ resources: defeatedResources(token, this.table.definitions()) }));
      this.expectNow({ hp: { ...this.now, current: 0 } });
    },
    'a reset': () => {
      this.edit((token) => ({ resources: restedResources(token, this.table.definitions()) }));
      this.expectNow({ hp: { ...this.now, current: this.now.max }, stress: startingValue(this.held.stress!.shown, 6) });
    },
    'a maximum by hand': () => {
      this.edit((token) => resourceUpdate(token, 'hp', { current: 25, max: 27 }, true));
      this.expectNow({ hp: { current: 25, max: 27, maxByHand: true } });
    },
    'the note': async () => {
      await this.table.editNote({ hp: 9 });
      const held = this.held.hp!.values['drains:hp'];
      if (held && !held.maxByHand) this.held.hp!.values['drains:hp'] = { current: Math.min(held.current, 9), max: 9 };
      MAXIMA.hp = 9;
    },
    'an undo': () => {
      this.table.undo(this.scenes[0]!);
      for (const [key, reading, before] of this.undone.pop()!) this.held[key]!.values[reading] = before;
    },
    'a second scene': () => {
      const tower = this.table.open(TOWER, [hurt('ayla', 'pc-ayla')]);
      this.scenes.push(tower);
      this.tokens.set(tower, ['ayla']);
    },
    'copies': async () => {
      await this.table.copy(this.scenes[0]!, 'orc');
    },
    'pastes': async () => {
      const cave = this.scenes[0]!;
      this.tokens.set(cave, [...this.tokens.get(cave)!, await this.table.paste(cave)]);
    },
    'a reload': () => {
      const [cave] = this.scenes;
      const again = reopened(this.table, CAVE, cave!);
      this.tokens.set(again, this.tokens.get(cave!)!);
      this.scenes[0] = again;
    },
  };

  async take(step: string): Promise<void> {
    await this.steps[step]!();
    await settle();
    for (const by of this.table.definitions()) {
      const value = judged(this.held[by.key]!, by);
      const home = COLLECTION.find(({ key }) => key === by.key)!;
      for (const scene of this.scenes) {
        for (const id of this.tokens.get(scene)!) {
          expect(heldValue(scene.token(id)!, by.key), `${id}'s ${by.key} after "${step}"`).toEqual(value);
          // An older Atlas, or a crash, finds the collection's own
          expect(scene.filed(id)[by.key], `${id}'s ${by.key} on file after "${step}"`).toEqual(numbers(this.held[by.key]!.values[readingOf(home)]!));
          expect(scene.filed(id)).not.toHaveProperty('shownReadings');
        }
      }
    }
  }
}

const numbers = ({ current, max }: HeldValue): object => ({ current, max });

const tables: ReadingsTable[] = [];
const table = async (characters?: unknown): Promise<ReadingsTable> => {
  const made = await readingsTable(characters);
  tables.push(made);
  return made;
};

afterEach(() => {
  for (const each of tables.splice(0)) each.close();
  MAXIMA.hp = 20;
  vi.restoreAllMocks();
});

const EDITS = ['the bar', 'damage to several', 'a kill', 'a reset', 'a maximum by hand', 'the note'];
/** What happens around an edit (`*`). */
const JOURNEYS = [
  ['the table starts', '*', 'the table closes', 'the table starts'],
  ['the table starts', '*', 'Collection', 'Campaign', 'the table closes'],
  ['the table starts', 'the bar', 'Collection', '*', 'Campaign', 'Collection', 'the table closes'],
  ['*', 'the table starts', 'the table closes'],
  ['the table starts', '*', 'the system reads other hit points', 'the bar', 'the system reads as before', 'the table closes'],
  ['the table starts', '*', 'the campaign loses its system', 'the table closes'],
  ['the table starts', '*', 'a second scene', 'the table closes'],
  ['the table starts', 'a second scene', '*', 'the table closes', 'the table starts'],
  ['the table starts', '*', 'copies', 'pastes', 'the table closes'],
  ['the table starts', '*', 'copies', 'the table closes', 'pastes', 'the table starts'],
  ['the table starts', '*', 'a reload', 'the table closes', 'a reload', 'the table starts'],
];
/** An edit of a note is no step of the map's. */
const UNDONE = [
  ['the table starts', '*', 'an undo', 'the table closes'],
  ['*', 'the table starts', 'an undo', 'the table closes'],
  ['the table starts', '*', 'Collection', 'the bar', 'Campaign', 'an undo', 'an undo', 'Collection', 'the table closes'],
];

describe('a value belongs to its reading, whatever changes it and whichever rules apply since', () => {
  const evenings = [...JOURNEYS.flatMap((journey) => EDITS.map((edit) => [edit, journey])), ...UNDONE.flatMap((journey) => EDITS.filter((edit) => edit !== 'the note' && !(edit === 'a kill' && journey[0] === '*')).map((edit) => [edit, journey]))] as [string, string[]][];
  it.each(evenings.map(([edit, journey]) => journey.map((step) => (step === '*' ? edit : step))).map((steps): [string, string[]] => [steps.join(', '), steps]))('%s', async (_name, steps) => {
    const evening = new Evening(await table());
    for (const step of steps) await evening.take(step);
  });

  it('is taken back on a monster by an undo after the table closed; a character\'s is in the campaign\'s file by then', async () => {
    const evening = new Evening(await table(), ['orc']);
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
  it('has one value, as a statblock answers both alike', () => {
    expect(readingOf({ field: 'Hit Points', direction: 'drains' })).toBe(readingOf({ field: 'hp', direction: 'drains' }));
    expect(readingOf({ field: 'Max Stress', direction: 'fills' })).toBe(readingOf({ field: 'max_stress', direction: 'fills' }));
    expect(readingOf({ field: 'hp', direction: 'fills' })).not.toBe(readingOf({ field: 'hp', direction: 'drains' }));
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
