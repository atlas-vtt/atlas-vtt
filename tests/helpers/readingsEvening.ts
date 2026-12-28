import { describe, expect, it, vi } from 'vitest';
import { readingOf } from '../../src/app/resources/collectionResources';
import { heldValue } from '../../src/app/resources/otherReadings';
import { defeatedResources, isSpent, resourceUpdate, restedResources, spentValue, startingValue } from '../../src/app/resources/resourceValues';
import type { HeldValue, Reading, ResourceDefinition } from '../../src/app/resources/resourceTypes';
import { selectionResourceUpdates } from '../../src/app/resources/selectionResourceChange';
import type { TokenEntity } from '../../src/app/types';
import { dnd5eSystem } from '../mocks/playedCampaignWorld';
import { CAMPAIGN, CHARACTERS_PATH } from './partyDevice';
import {
  CAVE, COLLECTION, filedTokens, hurt, newVault, OTHER_SYSTEM, readingsTable, reopened, settle, SYSTEM, TOWER, type OpenScene, type ReadingsTable, type Vault,
} from './readingsTable';

const MAXIMA: Record<string, number> = { hp: 20, hit_point: 31, alt_hp: 50, stress: 6, hope: 6 };

/** What a creature holds of one resource, by reading, and how it shows it; not at all where the rules in force do not track it. */
interface Held {
  values: Partial<Record<Reading, HeldValue>>;
  shown?: ResourceDefinition | undefined;
}

/** The rule everything is judged by: a reading has its own value; the first time it is full, or spent where the creature is. */
function judged(held: Held, by: ResourceDefinition): HeldValue {
  const spent = held.shown && isSpent(held.shown, held.values[readingOf(held.shown)]!);
  held.shown = by;
  return (held.values[readingOf(by)] ??= (spent ? spentValue : startingValue)(by, MAXIMA[by.field]!));
}

/** What happens to the Atlas after every step of an evening. */
export type Way = 'on one device' | 'with a new start of Obsidian after every step' | 'beside a second device';

interface EveningOptions {
  creatures?: readonly string[];
  way?: Way;
  /** Ayla's hit points as an Atlas before 0.25 kept them for the campaign, which names no reading. */
  older?: HeldValue;
}

/** One evening at the table with a player character (`ayla`) and a monster (`orc`), and what the rule says they hold. */
export class Evening {
  static async begun({ creatures = ['ayla', 'orc'], way = 'on one device', older }: EveningOptions = {}): Promise<Evening> {
    const evening = new Evening(await table(older && { 'pc-ayla': { resources: { hp: older } } }), creatures, way);
    if (older) evening.held.hp!.values['drains:hp'] = older;
    return evening;
  }

  readonly scenes: OpenScene[];
  /** The tokens that must agree with the rule, by scene. */
  private readonly tokens: string[][];
  private readonly held: Record<string, Held> = {
    hp: { values: { 'drains:hitpoint': { current: 28, max: 31 } }, shown: COLLECTION[0] },
    stress: { values: { 'fills:stress': { current: 2, max: 6 } }, shown: COLLECTION[1] },
    hope: { values: {} },
  };
  private readonly undone: [string, Reading, HeldValue][][] = [];
  /** Another device of the game master's with the same scene open, which only the campaign's files reach. */
  private second: { table: ReadingsTable; scene: OpenScene } | null = null;

  private constructor(private table: ReadingsTable, creatures: readonly string[], private readonly way: Way) {
    this.scenes = [table.open(CAVE, [hurt('ayla', 'pc-ayla'), hurt('orc', 'goblin')])];
    this.tokens = [[...creatures]];
  }

  private get now(): HeldValue {
    return this.held.hp!.values[readingOf(this.held.hp!.shown!)]!;
  }

  private get playing(): boolean {
    return this.table.play.playing() !== null;
  }

  /** Sets what the rule says a resource holds by the reading in force, and remembers it for an undo. */
  private expectNow(next: Record<string, HeldValue>): void {
    this.undone.push(Object.entries(next).map(([key, value]) => {
      const held = this.held[key]!;
      const reading = readingOf(held.shown!);
      const before = held.values[reading]!;
      held.values[reading] = value;
      return [key, reading, before];
    }));
  }

  private edit(change: (token: TokenEntity) => object): void {
    const { store } = this.scenes[0]!;
    const { tokens } = store.getState().objects;
    store.getState().updateTokens(['ayla', 'orc'].map((id) => ({ id, changes: change(tokens[id]!) })));
  }

  private hasSystem(resources: readonly ResourceDefinition[] | undefined): void {
    this.table.service.update(CAMPAIGN, { system: resources && { ...dnd5eSystem(), resources: [...resources] } });
  }

  readonly steps: Record<string, () => void | Promise<void>> = {
    'the table starts': () => this.table.play.play(CAMPAIGN),
    'the table closes': () => this.table.play.stop(),
    'Collection': () => this.table.service.useCollectionRules(CAMPAIGN, true),
    'Campaign': () => this.table.service.useCollectionRules(CAMPAIGN, false),
    'the system reads other hit points': () => this.hasSystem(OTHER_SYSTEM),
    'the system reads as before': () => this.hasSystem(SYSTEM),
    'the system reads as the collection': () => this.hasSystem(COLLECTION),
    'the campaign loses its system': () => this.hasSystem(undefined),
    'the bar': () => {
      const { max } = this.now;
      const next = { hp: { current: 12, max }, stress: { current: 4, max: 6 }, ...(this.held.hope!.shown && { hope: { current: 0, max: 6 } }) };
      this.edit((token) => ({ resources: { ...token.resources, ...next } }));
      this.expectNow({ ...next, hp: { ...this.now, current: 12 } });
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
      const { stress, hope } = this.held;
      this.expectNow({ hp: { ...this.now, current: this.now.max }, stress: startingValue(stress!.shown!, 6), ...(hope!.shown && { hope: startingValue(hope!.shown, 6) }) });
    },
    'a maximum by hand': () => {
      this.edit((token) => resourceUpdate(token, 'hp', { current: 25, max: 27 }, true));
      this.expectNow({ hp: { current: 25, max: 27, maxByHand: true } });
    },
    'the note': async () => {
      await Promise.all([this.table, ...(this.second ? [this.second.table] : [])].map((each) => each.editNote({ hp: 9 })));
      const held = this.held.hp!.values['drains:hp'];
      if (held && !held.maxByHand) this.held.hp!.values['drains:hp'] = { current: Math.min(held.current, 9), max: 9 };
      MAXIMA.hp = 9;
    },
    'an undo': () => {
      this.table.undo(this.scenes[0]!);
      for (const [key, reading, before] of this.undone.pop()!) this.held[key]!.values[reading] = before;
    },
    'a second scene': () => {
      this.scenes.push(this.table.open(TOWER, [hurt('ayla', 'pc-ayla')]));
      this.tokens.push(['ayla']);
    },
    'copies': async () => {
      await this.table.copy(this.scenes[0]!, 'orc');
    },
    'pastes': async () => {
      this.tokens[0]!.push(await this.table.paste(this.scenes[0]!));
    },
    'a reload': () => {
      this.scenes[0] = reopened(this.table, CAVE, this.scenes[0]!);
    },
    'an older Atlas on another device sets 15': async () => {
      const { files } = await this.table.vaultNow();
      const stored = JSON.parse(files[CHARACTERS_PATH]!) as { characters: Record<string, { resources: Record<string, HeldValue> }> };
      const { resources } = stored.characters['pc-ayla']!;
      const { maxByHand, ...held } = this.held.hp!.values['drains:hp']!;
      resources.hp = { ...held, current: Math.min(15, held.max), ...(maxByHand && { maxByHand }) };
      await this.table.synced({ [CHARACTERS_PATH]: JSON.stringify(stored) });
      this.held.hp!.values['drains:hp'] = resources.hp;
    },
  };

  async take(step: string): Promise<void> {
    await this.steps[step]!();
    await settle();
    const definitions = this.table.definitions();
    const values = new Map(definitions.map((by) => [by.key, judged(this.held[by.key]!, by)]));
    for (const [key, held] of Object.entries(this.held)) if (!values.has(key)) held.shown = undefined;
    this.agree(step, values);
    if (this.way === 'with a new start of Obsidian after every step') {
      await this.restart();
      this.agree(`${step}" and a new start of Obsidian "`, values);
    }
    if (this.way === 'beside a second device') await this.agreeElsewhere(step, values);
  }

  /** Every scene shows what the rule says, and its file holds the collection's own, where an older Atlas or a crash finds it. */
  private agree(step: string, values: ReadonlyMap<string, HeldValue>): void {
    this.scenes.forEach((scene, index) => {
      for (const id of this.tokens[index]!) {
        const filed = scene.filed(id);
        expect(filed).not.toHaveProperty('shownReadings');
        for (const [key, held] of Object.entries(this.held)) {
          expect(heldValue(scene.token(id)!, key), `${id}'s ${key} after "${step}"`).toEqual(values.get(key));
          const home = COLLECTION.find((each) => each.key === key);
          expect(filed[key], `${id}'s ${key} on file after "${step}"`).toEqual(home && numbers(held.values[readingOf(home)]!));
        }
      }
    });
  }

  private async restart(): Promise<void> {
    const { playing } = this;
    const again = await table(await this.table.vaultNow());
    if (playing) again.play.play(CAMPAIGN);
    const files = this.scenes.map((scene) => filedTokens(scene));
    this.table.close();
    this.table = again;
    files.forEach((tokens, index) => { this.scenes[index] = again.open([CAVE, TOWER][index]!, tokens); });
    await settle();
  }

  /** The other device gets the campaign's files and plays along: its own scene shows the same of the character. */
  private async agreeElsewhere(step: string, values: ReadonlyMap<string, HeldValue>): Promise<void> {
    const vault = await this.table.vaultNow();
    if (!this.second) {
      const other = await table(vault);
      this.second = { table: other, scene: other.open(CAVE, [hurt('ayla', 'pc-ayla')]) };
    }
    const { table: other, scene } = this.second;
    await other.synced(vault.files);
    if (this.playing) other.play.play(CAMPAIGN);
    else other.play.stop();
    await settle();
    if (this.playing) for (const [key, value] of values) expect(heldValue(scene.token('ayla')!, key), `ayla's ${key} on the other device after "${step}"`).toEqual(value);
    // Following along changes nothing it would send back
    expect((await other.vaultNow()).files, `the other device's files after "${step}"`).toEqual(vault.files);
  }
}

const numbers = ({ current, max }: HeldValue): object => ({ current, max });

const tables: ReadingsTable[] = [];
/** A game master's Atlas, new with what an earlier one kept of the characters, or over a vault. */
export const table = async (from?: unknown): Promise<ReadingsTable> => {
  const made = await readingsTable(from !== undefined && 'files' in (from as object) ? from as Vault : newVault(from));
  tables.push(made);
  return made;
};

/** Closes every Atlas a test opened. */
export function closeTables(): void {
  for (const each of tables.splice(0)) each.close();
  MAXIMA.hp = 20;
  vi.restoreAllMocks();
}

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
  // The campaign's own rules never played, so an older Atlas's place in its file stays empty
  ['Collection', 'the table starts', '*', 'a second scene', 'the table closes', 'the table starts'],
  ['Collection', 'the table starts', '*', 'the campaign loses its system', 'a second scene', 'the table closes'],
  ['Collection', 'the table starts', '*', 'the system reads as the collection', 'a second scene', 'the table closes'],
  // Another system that counts what the collection does not track the other way
  ['the table starts', '*', 'the table closes', 'the system reads other hit points', 'the table starts', 'the table closes', 'the system reads as before', 'the table starts'],
];
/** A campaign an Atlas before 0.25 kept Ayla's 12 hit points of 20 in, or keeps them in now on another device. */
const OLDER = [
  ['the table starts', 'the campaign loses its system', '*', 'a second scene', 'the table closes'],
  ['the table starts', 'the system reads other hit points', '*', 'a second scene', 'the system reads as before', 'the table closes'],
  ['the table starts', 'the table closes', 'the campaign loses its system', 'the table starts', '*'],
  ['Collection', 'the table starts', '*', 'a second scene', 'Campaign', 'the campaign loses its system'],
  ['the table starts', '*', 'an older Atlas on another device sets 15', 'the system reads other hit points', 'a second scene', 'the system reads as before', 'the table closes'],
  ['the table starts', '*', 'an older Atlas on another device sets 15', 'the campaign loses its system', 'a second scene', 'the table closes'],
];
/** An edit of a note is no step of the map's. */
const UNDONE = [
  ['the table starts', '*', 'an undo', 'the table closes'],
  ['*', 'the table starts', 'an undo', 'the table closes'],
  ['the table starts', '*', 'Collection', 'the bar', 'Campaign', 'an undo', 'an undo', 'Collection', 'the table closes'],
];

const evenings = (journeys: string[][], edits: (journey: string[]) => string[] = () => EDITS): [string, string[]][] => journeys
  .flatMap((journey) => edits(journey).map((edit) => journey.map((step) => (step === '*' ? edit : step))))
  .map((steps) => [steps.join(', '), steps]);

async function play(steps: readonly string[], options: EveningOptions): Promise<void> {
  const evening = await Evening.begun(options);
  for (const step of steps) await evening.take(step);
}

/** The rule over every way of changing a value times every way of changing the rules, `way`. */
export function describeEvenings(way: Way): void {
  describe(`a value belongs to its reading, whatever changes it and whichever rules apply since, ${way}`, () => {
    it.each(evenings(JOURNEYS))('%s', (_name, steps) => play(steps, { way }));

    it.each(evenings(OLDER))('with a number an earlier Atlas kept: %s', (_name, steps) => play(steps, { way, creatures: ['ayla'], older: { current: 12, max: 20 } }));

    // The steps of an undo go with the session
    if (way === 'with a new start of Obsidian after every step') return;
    it.each(evenings(UNDONE, ([first]) => EDITS.filter((edit) => edit !== 'the note' && !(edit === 'a kill' && first === '*'))))('%s', (_name, steps) => play(steps, { way }));
  });
}
