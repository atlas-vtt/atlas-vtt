import type { Rect } from '../scanTypes';
import { abilityPlaces } from './abilityTable';
import { LEGENDARY_INTRO, type BodyItem, type Section } from './headings';
import type { LabelKey } from './labels';
import type { ReadLine } from './lines';
import { spanOf } from './looks';

/**
 * Where each value of a statblock was read, by the key of the built-in template it fills (`stats.0`
 * for one score of the table): one rectangle per band its words stand in, so a value that runs on
 * into the next column covers none of the column between. In pixels of the page raster.
 */
export type FieldPlaces = Readonly<Record<string, readonly Rect[]>>;

/** The words each value was read from, gathered as the reading goes. */
export class Places {
  private readonly byKey = new Map<string, Map<number, Rect[]>>();

  /** The words of `lines` were read for every key of `keys`. */
  lines(keys: readonly string[], lines: readonly (ReadLine | undefined)[]): void {
    for (const line of lines) {
      if (line) this.words(keys, line.part, line.words);
    }
  }

  /** `words`, of the band `part`, were read for every key of `keys`. */
  words(keys: readonly string[], part: number, words: readonly Rect[]): void {
    if (words.length === 0) return;
    for (const key of keys) {
      const parts = this.byKey.get(key) ?? new Map<number, Rect[]>();
      parts.set(part, [...(parts.get(part) ?? []), ...words]);
      this.byKey.set(key, parts);
    }
  }

  /** Every key's rectangles, one per band, in the order of the bands. */
  result(): FieldPlaces {
    const out: Record<string, Rect[]> = {};
    for (const [key, parts] of this.byKey) {
      out[key] = [...parts.entries()].sort(([a], [b]) => a - b).flatMap(([, words]) => spanOf(words) ?? []);
    }
    return out;
  }
}

/** The fields a labelled line fills, by its label. */
const LABEL_FIELDS: ReadonlyMap<LabelKey, readonly string[]> = new Map<LabelKey, readonly string[]>([
  ['skills', ['skillsaves']],
  ['damage_vulnerabilities', ['damage_vulnerabilities']],
  ['damage_resistances', ['damage_resistances']],
  ['immunities', ['damage_immunities', 'condition_immunities']],
  ['gear', ['gear']],
  ['senses', ['senses']],
  ['languages', ['languages']],
  ['cr', ['cr']],
]);

/** The ability table: the scores and saves it holds as a whole, and each ability (`stats.0` to `stats.5`) where its row tells them apart. */
export function placeTable(places: Places, table: readonly ReadLine[]): void {
  places.lines(['stats', 'saves'], table);
  abilityPlaces(table).forEach((place, index) => {
    if (place) places.words([`stats.${index}`], place.part, place.words);
  });
}

/** The labelled lines, each with the lines it runs over. */
export function placeLabelled(places: Places, read: Partial<Record<LabelKey, readonly ReadLine[]>>): void {
  for (const [label, fields] of LABEL_FIELDS) places.lines(fields, read[label] ?? []);
}

/** Each section's entries, under the heading that names it; the entries before any heading are traits. */
export function placeSections(places: Places, items: readonly BodyItem[]): void {
  let section: Section = 'traits';
  for (const item of items) {
    if (item.kind === 'heading') {
      if (item.section) section = item.section;
      continue;
    }
    places.lines(LEGENDARY_INTRO.test(item.line.text) ? [section, 'legendary_description'] : [section], [item.line]);
  }
}
