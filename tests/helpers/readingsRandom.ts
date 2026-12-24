import { afterEach, expect, it, vi } from 'vitest';
import { resourceUpdate } from '../../src/app/resources/resourceValues';
import type { HeldValue, ResourceDefinition } from '../../src/app/resources/resourceTypes';
import { heldValue } from '../../src/app/resources/otherReadings';
import { dnd5eSystem } from '../mocks/playedCampaignWorld';
import { HP, STRESS } from '../mocks/resourceFixtures';
import { CAMPAIGN, CAMPAIGN_FOLDER, campaignFile, CHARACTERS_PATH } from './partyDevice';
import { KEYS, PLAYER, ReadingsModel, type Held, type Name, type SceneModel } from './readingsModel';
import { CAVE, filedTokens, hurt, KEEP, readingsTable, settle, SYSTEM, TOWER, type OpenScene, type ReadingsTable, type Vault } from './readingsTable';

/** The same numbers for the same seed (mulberry32). */
function randomOf(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STRESSES: readonly ResourceDefinition[] = [{ ...STRESS, field: 'stress', direction: 'fills' }, { ...STRESS, field: 'stress', direction: 'drains' }];
const HOPES: readonly ResourceDefinition[] = [SYSTEM[2]!, { ...SYSTEM[2]!, direction: 'fills' }];
const hitPoints = (...fields: string[]): ResourceDefinition[] => fields.flatMap((field) => [{ ...HP, field }, { ...HP, field, direction: 'fills' as const }]);

/** What the statblock of every creature holds, and what the collection and the campaign's system may read of it. */
const SHEETS = [
  { sheet: { hp: 20, hit_point: 31, alt_hp: 50, stress: 6, hope: 6 }, collection: hitPoints('hp', 'hit_points', 'hit_point', 'alt_hp'), system: hitPoints('hp', 'hit_points', 'alt_hp'), scenes: [CAVE, TOWER, KEEP] },
  // Both names of the hit points, each a field of its own
  { sheet: { hp: 20, hit_points: 44, hit_point: 31, alt_hp: 50, stress: 6, hope: 6 }, collection: hitPoints('hit_points', 'hit_point'), system: hitPoints('hp', 'alt_hp'), scenes: [CAVE, TOWER] },
];

interface Scene {
  readonly path: string;
  readonly model: SceneModel;
  open: OpenScene | null;
  /** The tokens as its file holds them while it is closed. */
  filed: ReturnType<typeof filedTokens>;
}

/** The player character's entry in `characters.json`, and one no scene has a token of: nothing may ever touch that. */
const BRAM = {
  resources: { hp: { current: 5, max: 30, reading: 'drains:hp' } },
  readings: { hp: { 'drains:hitpoint': { current: 9, max: 31 } }, stress: { 'fills:stress': { current: 1, max: 6 } } },
};
type Filed = { resources?: Record<string, HeldValue & { reading?: string }>; readings?: Record<string, Record<string, HeldValue>> };

/** One Atlas (and at times a second device beside it) through random steps, held against `ReadingsModel` after each. */
class Run {
  readonly steps: string[] = [];
  private table!: ReadingsTable;
  private second: { table: ReadingsTable; scene: Scene } | null = null;
  private readonly scenes: Scene[];
  private readonly model: ReadingsModel;
  private readonly kind: (typeof SHEETS)[number];

  constructor(private readonly random: () => number) {
    const sheets = random() < 0.8 ? SHEETS[0]! : SHEETS[1]!;
    // Of one field's two names the collection has the same all evening: a file does not say which its number was by
    const never = this.pick(['hp', 'hit_points']);
    this.kind = sheets === SHEETS[0] ? { ...sheets, collection: sheets.collection.filter(({ field }) => field !== never) } : sheets;
    const { collection, system, sheet } = this.kind;
    this.model = new ReadingsModel({
      collections: { dungeon: [this.pick(collection), this.pick(STRESSES)], keep: SYSTEM },
      system: random() < 0.8 ? [this.pick(system), this.pick(STRESSES), ...(random() < 0.6 ? [this.pick(HOPES)] : [])] : null,
      resting: false, playing: false, sheet,
    });
    this.scenes = this.kind.scenes.map((path) => this.scene(path));
  }

  private pick<T>(from: readonly T[]): T {
    return from[Math.floor(this.random() * from.length)]!;
  }

  /** A number that is often one of the ends, where full and spent have to stay so. */
  private number(max: number): number {
    return this.pick([0, max, Math.floor(this.random() * (max + 1)), Math.floor(this.random() * (max + 1))]);
  }

  private scene(path: string): Scene {
    const collection = path === KEEP ? 'keep' : 'dungeon';
    const values = Object.fromEntries(['ayla', 'orc'].map((id): [string, Record<string, HeldValue>] => [id, Object.fromEntries(KEYS.flatMap((key) => {
      const name = this.model.readingOf(this.model.rules.collections[collection], key);
      const max = name && this.maxOf(name);
      return max ? [[key, { current: this.number(max), max }]] : [];
    }))]));
    return {
      path, open: null, model: this.model.scene(collection, values),
      filed: Object.entries(values).map(([id, resources]) => ({ ...hurt(id, id === PLAYER ? 'pc-ayla' : 'goblin'), resources: structuredClone(resources) }) as never),
    };
  }

  private maxOf(name: Name): number {
    return (this.kind.sheet as Record<string, number>)[name.slice(name.indexOf(':') + 1)]!;
  }

  private get system(): object | undefined {
    const { system } = this.model.rules;
    return system ? { ...dnd5eSystem(), resources: [...system] } : undefined;
  }

  /** The vault an evening starts from: without values of the campaign's, with those an Atlas before 0.25 left, or with today's. */
  private vault(): Vault {
    const ayla: Filed = {};
    const before025 = this.random() < 0.5;
    if (this.random() < 0.7) {
      for (const key of ['hp', 'stress']) {
        const name = this.model.older(key)!;
        const value = { current: this.number(this.maxOf(name)), max: this.maxOf(name) };
        (ayla.resources ??= {})[key] = { ...value, ...(!before025 && { reading: name.replaceAll('_', '') }) };
        this.model.party[key] = { [name]: value };
      }
    }
    const characters = { 'pc-bram': BRAM, ...(ayla.resources && { 'pc-ayla': ayla }) };
    return {
      sheet: { name: 'Sheet', ...this.kind.sheet }, collection: this.model.rules.collections.dungeon,
      files: {
        [`${CAMPAIGN_FOLDER}/campaign.json`]: campaignFile({ ...(this.system && { system: this.system }) }),
        [CHARACTERS_PATH]: JSON.stringify({ format: 1, campaignId: CAMPAIGN, characters }),
      },
    };
  }

  async begin(): Promise<void> {
    this.table = await readingsTable(this.vault());
    for (const scene of [...this.scenes]) if (scene.path !== KEEP && this.random() < 0.8) this.open(scene);
    if (this.random() < 0.25) {
      const table = await readingsTable(await this.table.vaultNow());
      this.second = { table, scene: this.scene(CAVE) };
      this.second.scene.open = table.open(CAVE, this.second.scene.filed);
    }
    await this.agree('the start');
  }

  private open(scene: Scene): void {
    this.model.reopened(scene.model);
    scene.open = this.table.open(scene.path, scene.filed);
    // The view that opened last is the last to be asked
    this.scenes.push(...this.scenes.splice(this.scenes.indexOf(scene), 1));
  }

  private close(scene: Scene): void {
    scene.filed = filedTokens(scene.open!);
    scene.open!.close();
    scene.open = null;
  }

  private get shown(): Scene[] {
    return this.scenes.filter((scene) => scene.open);
  }

  /** Sets a number on a creature as the bar does, at times with a maximum by hand. */
  private edit(table: ReadingsTable, scene: Scene): (() => void) | null {
    const id = this.pick(['ayla', 'orc']);
    const token = scene.open!.token(id)!;
    const key = this.pick(KEYS.filter((each) => token.resources?.[each] && this.model.applying(scene.model.collection, each)));
    if (!key) return null;
    const hand = this.random() < 0.15;
    const { max } = token.resources![key]!;
    const next = hand ? { current: 4, max: 7 } : { current: this.number(max), max };
    scene.open!.store.getState().updateToken(id, resourceUpdate(token, key, next, hand));
    const byHand = hand || token.overriddenMax?.includes(key);
    const held: HeldValue = { ...next, ...(byHand && { maxByHand: true }) };
    this.steps.push(`${table === this.table ? '' : 'the second device: '}${id}'s ${key} is ${JSON.stringify(held)} in ${scene.path.split('/').pop()}`);
    // Setting the number a token shows says nothing, also where the campaign's is another than its maximum allows
    if (JSON.stringify(heldValue(scene.open!.token(id)!, key)) === JSON.stringify(heldValue(token, key))) return null;
    const { creatures } = scene.model;
    const before = structuredClone([creatures[id]![key]!, this.model.party[key]]) as [Held, Record<Name, HeldValue> | undefined];
    this.model.edit(scene.model, id, key, held);
    return () => {
      table.undo(scene.open!);
      [creatures[id]![key]] = before;
      if (before[1]) this.model.party[key] = before[1];
      this.steps.push('which is undone');
    };
  }

  /** `characters.json` as another Atlas writes it: today's sets a value where it lies, one before 0.25 the one it knows, and forgets its name. */
  private async editFile(older: boolean): Promise<void> {
    const { files } = await this.table.vaultNow();
    const stored = JSON.parse(files[CHARACTERS_PATH]!) as { characters: Record<string, Filed> };
    const entry = stored.characters['pc-ayla'];
    const key = this.pick(['hp', 'stress']);
    const kept = entry?.resources?.[key];
    const name = this.model.older(key)!;
    if (!kept || this.oneName(kept.reading ?? name) !== name) return;
    const value = { current: this.number(kept.max), max: kept.max, ...(kept.maxByHand && { maxByHand: true as const }) };
    entry.resources![key] = { ...value, ...(!older && { reading: kept.reading ?? name.replaceAll('_', '') }) };
    this.model.party[key]![name] = value;
    this.steps.push(`${older ? 'an Atlas before 0.25' : 'another Atlas'} writes ${name} of ${key} as ${JSON.stringify(value)}`);
    await this.table.synced({ [CHARACTERS_PATH]: JSON.stringify(stored) });
  }

  /** A reading as the model names it: by the field the sheet has. */
  private oneName(reading: string): Name {
    const [way, field = ''] = reading.split(':');
    const fields: Record<string, string> = { hitpoint: 'hit_point', althp: 'alt_hp', hitpoints: 'hit_points' in this.kind.sheet ? 'hit_points' : 'hp' };
    return field === '' ? reading : `${way}:${fields[field] ?? field}`;
  }

  private async restart(): Promise<void> {
    const late = this.random() < 0.5;
    this.steps.push(`Obsidian starts again${late ? ', the library is read late' : ''}`);
    const again = await readingsTable(await this.table.vaultNow(), late);
    const { shown } = this;
    for (const scene of shown) this.close(scene);
    this.table.close();
    this.table = again;
    if (this.model.rules.playing) again.play.play(CAMPAIGN);
    for (const scene of shown) this.open(scene);
    if (!late) return;
    await settle();
    again.indexRead(true);
  }

  /** The rules change alike on both devices. */
  private async everywhere(change: (table: ReadingsTable) => void): Promise<void> {
    change(this.table);
    if (!this.second) return;
    await settle();
    await this.second.table.synced((await this.table.vaultNow()).files);
    change(this.second.table);
  }

  private async step(): Promise<void> {
    const { rules } = this.model;
    const way = this.random();
    if (way < 0.18) {
      rules.playing = !rules.playing;
      this.steps.push(rules.playing ? 'the table starts' : 'the table closes');
      await this.everywhere((table) => (rules.playing ? table.play.play(CAMPAIGN) : table.play.stop()));
    } else if (way < 0.25 && rules.system) {
      rules.resting = !rules.resting;
      this.steps.push(rules.resting ? 'the maps play by their collections' : 'the maps play by the campaign');
      this.table.service.useCollectionRules(CAMPAIGN, rules.resting);
    } else if (way < 0.31 && !rules.resting) {
      rules.system = this.random() < 0.25 ? null : [this.pick(this.kind.system), this.pick(STRESSES), ...(this.random() < 0.6 ? [this.pick(HOPES)] : [])];
      this.steps.push(`the campaign's system: ${JSON.stringify(rules.system?.map((each) => this.model.name(each)))}`);
      this.table.service.update(CAMPAIGN, { system: this.system as never });
    } else if (way < 0.4) {
      rules.collections.dungeon = [this.pick(this.kind.collection), this.pick(STRESSES)];
      this.steps.push(`the collection: ${rules.collections.dungeon.map(({ field, direction }) => `${direction}:${field}`).join(', ')}`);
      this.model.collectionEdited([...this.shown, ...(this.second ? [this.second.scene] : [])].map((scene) => scene.model));
      const { dungeon } = rules.collections;
      await this.everywhere((table) => table.editCollection(dungeon));
    } else if (way < 0.55) {
      const scene = this.pick(this.scenes);
      this.steps.push(`${scene.path.split('/').pop()} is ${scene.open ? 'closed' : 'opened'}`);
      if (scene.open) this.close(scene);
      else this.open(scene);
    } else if (way < 0.62) {
      await this.restart();
    } else if (way < 0.72) {
      await this.editFile(this.random() < 0.5);
    } else if (way < 0.78 && this.second) {
      this.edit(this.second.table, this.second.scene);
      await settle();
      const { files } = await this.second.table.vaultNow();
      await this.table.synced(files);
    } else if (this.shown.length > 0) {
      const undo = this.edit(this.table, this.pick(this.shown));
      if (undo && this.random() < 0.15) {
        await settle();
        undo();
      }
    }
  }

  async go(steps: number): Promise<void> {
    for (let step = 0; step < steps; step++) {
      const before = this.steps.length;
      await this.step();
      if (this.steps.length > before) await this.agree(this.steps.at(-1)!);
    }
  }

  private async agree(step: string): Promise<void> {
    await settle();
    const { files } = await this.table.vaultNow();
    this.agreeDevice(this.shown, files, step);
    if (!this.second) return;
    const { table, scene } = this.second;
    await table.synced(files);
    await settle();
    const { files: sent } = await table.vaultNow();
    const known = JSON.stringify(this.model.party);
    this.agreeDevice([scene], sent, `${step}" on the second device "`);
    if (JSON.stringify(this.model.party) === known) return expect(sent, `what the second device sends back after "${step}"`).toEqual(files);
    // It had a number of the character's the campaign had none of
    await this.table.synced(sent);
    this.agreeDevice(this.shown, sent, `${step}" and what the second device had to say "`);
  }

  /** A device's scenes and the campaign's file agree with the rule. */
  private agreeDevice(scenes: readonly Scene[], files: Vault['files'], step: string): void {
    const { characters } = JSON.parse(files[CHARACTERS_PATH]!) as { characters: Record<string, Filed> };
    const kept = this.partyOf(characters['pc-ayla'] ?? {});
    this.model.settle(scenes.map((scene) => scene.model), (key, name) => kept[key]?.[name]);
    for (const scene of scenes) this.agreeScene(scene, step);
    expect(characters['pc-bram'], `Bram, whom nobody touched, after "${step}"`).toEqual(BRAM);
    const party = Object.fromEntries(Object.entries(this.model.party).filter(([, values]) => Object.keys(values).length > 0));
    expect(kept, `what the campaign keeps after "${step}"`).toEqual(party);
  }

  /** The values of a characters file, by the names of the model. */
  private partyOf({ resources = {}, readings = {} }: Filed): Record<string, Record<Name, HeldValue>> {
    const values: Record<string, Record<Name, HeldValue>> = {};
    const put = (key: string, reading: string, { current, max, maxByHand }: HeldValue): void => {
      const name = this.oneName(reading);
      const held = (values[key] ??= {});
      expect(held, `${key} by ${name} is kept once`).not.toHaveProperty([name]);
      held[name] = { current, max, ...(maxByHand && { maxByHand }) };
    };
    for (const [key, held] of Object.entries(resources)) put(key, held.reading ?? this.waitingName(key, Object.keys(readings[key] ?? {})), held);
    for (const [key, held] of Object.entries(readings)) for (const [reading, value] of Object.entries(held)) put(key, reading, value);
    return values;
  }

  /** The name of a value an Atlas before 0.25 left without one, which its file waits for until the campaign is played or its system changes: the one of the campaign's names the file does not say. */
  private waitingName(key: string, said: readonly string[]): Name {
    expect(this.model.rules.playing, `${key} has no name on file though the campaign is played`).toBe(false);
    const names = Object.keys(this.model.party[key] ?? {}).filter((name) => !said.some((reading) => this.oneName(reading) === name));
    expect(names, `the names ${key} may have`).toHaveLength(1);
    return names[0] as Name;
  }

  private agreeScene(scene: Scene, step: string): void {
    for (const [id, creature] of Object.entries(scene.model.creatures)) {
      const token = scene.open!.token(id)!;
      const filed = scene.open!.filed(id);
      const where = `${id} in ${scene.path.split('/').pop()} after "${step}"`;
      expect(filed, where).not.toHaveProperty('shownReadings');
      for (const [key, { values, shown }] of Object.entries(creature)) {
        expect(heldValue(token, key), `${key} of ${where}`).toEqual(shown ? values[shown] : undefined);
        const home = scene.model.home[key];
        const own = home && values[home];
        expect(filed[key], `${key} on file of ${where}`).toEqual(own && { current: own.current, max: own.max });
        const others = (filed.otherReadings as Record<string, Record<string, HeldValue>> | undefined)?.[key] ?? {};
        const named = Object.fromEntries(Object.entries(others).map(([reading, value]) => [this.oneName(reading), value]));
        expect(named, `the other readings of ${key} on file of ${where}`).toEqual(Object.fromEntries(Object.entries(values).filter(([name]) => name !== home)));
      }
    }
  }

  end(): void {
    this.table?.close();
    this.second?.table.close();
  }
}

/** Plays one random evening; what went before a failure is in its message. */
async function randomEvening(seed: number, steps = 18): Promise<void> {
  const run = new Run(randomOf(seed));
  try {
    await run.begin();
    await run.go(steps);
  } catch (error) {
    throw new Error(`seed ${seed}: ${run.steps.join(' → ')}\n${error instanceof Error ? error.message : String(error)}`, { cause: error });
  } finally {
    run.end();
  }
}

/** Evenings played at once, since most of each is waiting for its files. */
const TOGETHER = 25;

/** `count` random evenings, the same ones every time. */
export function describeRandomEvenings(first: number, count: number): void {
  afterEach(() => vi.restoreAllMocks());

  it.each(Array.from({ length: count / TOGETHER }, (_, index) => first + index * TOGETHER))('every value stays with its reading through random evenings, from seed %i', async (seed) => {
    await Promise.all(Array.from({ length: TOGETHER }, (_, index) => randomEvening(seed + index)));
  }, 60_000);
}
