import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { Rect } from '../../geometry/rect';
import { detailDoubt, type Doubt } from '../../scanJob/doubtKind';
import { wholePoints, type FieldRegions } from '../../scanJob/fieldRegions';
import { placesOf, type PlacedText } from './placedText';

/** What stands for letters the page's font does not say. */
const LETTERLESS = /\ufffd/;

/** One entry of a list, by the keys the template gives its parts; a part left empty is left out. */
export type Entry = Readonly<Record<string, FieldValue | null | undefined>>;

const holds = (value: FieldValue | null | undefined): value is FieldValue => value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0);

/** The values read of one statblock, each with where it stands and whether it is sure. */
export class ReadValues {
  readonly fields: Record<string, FieldValue> = {};
  private readonly places = new Map<string, PlacedText[]>();
  private readonly unsure = new Set<string>();

  put(key: string, value: FieldValue | null | undefined, ...from: readonly PlacedText[]): void {
    if (!holds(value)) return;
    this.fields[key] = value;
    this.places.set(key, [...(this.places.get(key) ?? []), ...from]);
  }

  entry(key: string, entry: Entry, from: PlacedText): void {
    const own = Object.fromEntries(Object.entries(entry).flatMap(([part, value]) => (holds(value) ? [[part, value]] : [])));
    const known = this.fields[key];
    const list = Array.isArray(known) ? known : [];
    this.fields[key] = [...list, own];
    this.places.set(`${key}.${list.length}`, [from]);
  }

  /** The value under `key` was not read as such values are printed, or is not there though every such statblock has it. */
  doubt(key: string): void {
    this.unsure.add(key);
  }

  get doubts(): Doubt[] {
    const parts = Object.entries(this.fields).flatMap(([key, value]): (readonly [string, FieldValue])[] => (Array.isArray(value) ? value.map((each, at) => [`${key}.${at}`, each]) : [[key, value]]));
    const unread = parts.filter(([, value]) => LETTERLESS.test(JSON.stringify(value)));
    return [...[...this.unsure].map((key) => detailDoubt('field-check', key)), ...unread.map(([path]) => detailDoubt('print-letters', path))];
  }

  /** Where the values stand on `page`. */
  regions(page: number): FieldRegions | undefined {
    const own = [...this.places].flatMap(([key, texts]) => {
      const rects = texts.flatMap((text): readonly Rect[] => placesOf(text).get(page) ?? []);
      return rects.length > 0 ? [[key, rects.map(wholePoints)] as const] : [];
    });
    return own.length > 0 ? Object.fromEntries(own) : undefined;
  }
}
