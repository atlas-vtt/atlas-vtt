/**
 * What the rule says every token and `characters.json` hold after any order of steps, worked out
 * beside the real modules without any of theirs: a value belongs to its reading, a campaign's
 * characters have one of each for all scenes, every other token its own.
 */
import type { HeldValue, ResourceDefinition } from '../../src/app/resources/resourceTypes';

/** A reading as the rule tells it: how it counts, and the field as the creature's statblock has it. */
export type Name = string;
type Values = Record<Name, HeldValue>;

/** What a creature holds of one resource, and by which reading it shows it; by none where nothing tracks it. */
export interface Held {
  values: Values;
  shown: Name | null;
}

export interface SceneModel {
  readonly collection: 'dungeon' | 'keep';
  readonly creatures: Readonly<Record<string, Record<string, Held>>>;
  /** How the scene's collection read each resource when the scene last heard. */
  home: Record<string, Name>;
}

/** The rules in force, and the statblock every creature links. */
export interface ModelRules {
  collections: Record<SceneModel['collection'], readonly ResourceDefinition[]>;
  system: readonly ResourceDefinition[] | null;
  resting: boolean;
  playing: boolean;
  readonly sheet: Readonly<Record<string, number>>;
}

export const KEYS = ['hp', 'stress', 'hope'] as const;
/** The player character; any other creature has no values of the campaign's. */
export const PLAYER = 'ayla';

const direction = (name: Name): string => name.slice(0, name.indexOf(':'));
const loses = (name: Name): boolean => direction(name) === 'drains';
const whole = (name: Name, max: number): HeldValue => ({ current: loses(name) ? max : 0, max });
const spent = (name: Name, { current, max }: HeldValue): boolean => max > 0 && (loses(name) ? current <= 0 : current >= max);
const gone = (name: Name, max: number): HeldValue => ({ current: loses(name) ? 0 : max, max });

export class ReadingsModel {
  /** What the campaign keeps of the player character. */
  readonly party: Record<string, Values> = {};

  constructor(readonly rules: ModelRules) {}

  /** The field a definition reads of the sheet: `hp` and `hit_points` are one unless it has both. */
  name({ field, direction: way }: ResourceDefinition): Name {
    return `${way}:${field === 'hit_points' && this.rules.sheet.hit_points === undefined ? 'hp' : field}`;
  }

  private max(name: Name): number {
    return this.rules.sheet[name.slice(name.indexOf(':') + 1)]!;
  }

  readingOf(definitions: readonly ResourceDefinition[] | null, key: string): Name | null {
    const definition = definitions?.find((each) => each.key === key);
    return definition ? this.name(definition) : null;
  }

  /** By which reading the scenes of a collection show a resource now. */
  applying(collection: SceneModel['collection'], key: string): Name | null {
    const { playing, system, resting, collections } = this.rules;
    return (playing && !resting ? this.readingOf(system, key) : null) ?? this.readingOf(collections[collection], key);
  }

  /** The reading an Atlas before 0.25 takes the one value it knows for. */
  older(key: string): Name | null {
    return this.readingOf(this.rules.system, key) ?? this.readingOf(this.rules.collections.dungeon, key);
  }

  /** A scene as its collection's rules hold it, with nothing of any campaign. */
  scene(collection: SceneModel['collection'], values: Readonly<Record<string, Readonly<Record<string, HeldValue>>>>): SceneModel {
    const home = this.homeOf(collection);
    const creatures = Object.fromEntries(Object.entries(values).map(([id, held]) => [id, Object.fromEntries(KEYS.map((key): [string, Held] => {
      const name = home[key];
      return [key, { values: name && held[key] ? { [name]: held[key] } : {}, shown: name ?? null }];
    }))]));
    return { collection, creatures, home };
  }

  private homeOf(collection: SceneModel['collection']): Record<string, Name> {
    return Object.fromEntries(KEYS.flatMap((key) => {
      const name = this.readingOf(this.rules.collections[collection], key);
      return name ? [[key, name]] : [];
    }));
  }

  /** The scene is saved and opened again: its file names no reading for the collection's numbers, so they are taken by the one the collection has now. */
  reopened(scene: SceneModel): void {
    const home = this.homeOf(scene.collection);
    for (const held of Object.values(scene.creatures)) {
      for (const key of KEYS) if (!home[key]) held[key]!.shown = null;
      for (const [key, name] of Object.entries(home)) {
        const each = held[key]!;
        const saved = scene.home[key]!;
        const value = each.values[saved];
        each.shown = name;
        if (saved === name || !value) continue;
        delete each.values[saved];
        if (each.values[name]) each.values.untracked = value;
        else each.values[name] = value;
      }
    }
    scene.home = home;
  }

  /** The collection of open scenes reads otherwise since: each creature is as full or as hurt by the new reading as it was, unless it has a value by it. */
  collectionEdited(scenes: readonly SceneModel[]): void {
    for (const scene of scenes) {
      const home = this.homeOf(scene.collection);
      for (const held of Object.values(scene.creatures)) {
        for (const [key, name] of Object.entries(home)) {
          const { values } = held[key]!;
          const before = scene.home[key]!;
          const value = values[before];
          if (before !== name && value) values[name] ??= this.carried(before, name, value);
        }
      }
      scene.home = home;
    }
  }

  private carried(before: Name, name: Name, value: HeldValue): HeldValue {
    const max = value.maxByHand ? value.max : this.max(name);
    const left = loses(before) === loses(name) ? value.current : value.max - value.current;
    const next = spent(before, value) ? gone(name, max) : value.current === whole(before, value.max).current ? whole(name, max) : { current: Math.min(left, max), max };
    return value.maxByHand ? { ...next, maxByHand: true } : next;
  }

  /**
   * Every open scene shows its creatures by the rules in force: what they hold by them, else a start. The campaign
   * takes what it lacks from a scene; `took` says which of several scenes' numbers it was, since nothing orders them.
   */
  settle(scenes: readonly SceneModel[], took: (key: string, name: Name) => HeldValue | undefined): void {
    for (const { collection, creatures } of scenes) {
      for (const held of Object.values(creatures)) {
        for (const key of KEYS) {
          const each = held[key]!;
          const name = this.applying(collection, key);
          if (name) each.values[name] ??= each.shown && each.values[each.shown] && spent(each.shown, each.values[each.shown]!) ? gone(name, this.max(name)) : whole(name, this.max(name));
          each.shown = name;
        }
      }
    }
    if (this.rules.playing) for (const key of KEYS) this.share(scenes, key, took);
  }

  private share(scenes: readonly SceneModel[], key: string, took: (key: string, name: Name) => HeldValue | undefined): void {
    for (const { creatures } of scenes) {
      const held = creatures[PLAYER]?.[key];
      if (!held?.shown) continue;
      const name = held.shown;
      const kept = (this.party[key] ??= {});
      if (!kept[name]) {
        const offered = scenes.map((scene) => scene.creatures[PLAYER]?.[key]).filter((each) => each?.shown === name).map((each) => each!.values[name]!);
        const taken = took(key, name);
        kept[name] = offered.find((each) => JSON.stringify(each) === JSON.stringify(taken)) ?? offered[0]!;
      }
      held.values[name] = this.shownOf(kept[name], held.values[name]!);
    }
  }

  /** A character's token keeps the maximum its statblock gives, unless one was set by hand on either. */
  private shownOf(kept: HeldValue, own: HeldValue): HeldValue {
    if (kept.maxByHand || own.maxByHand) return { ...kept };
    return { current: Math.min(kept.current, own.max), max: own.max };
  }

  /** A value set on a creature of an open scene. */
  edit(scene: SceneModel, creature: string, key: string, value: HeldValue): void {
    const held = scene.creatures[creature]![key]!;
    held.values[held.shown!] = value;
    if (creature === PLAYER && this.rules.playing) (this.party[key] ??= {})[held.shown!] = value;
  }
}
