import type { FieldValue } from '../atlasModel/statblocks/model/templateTypes';
import type { Rect } from '../geometry/rect';
import { asPrinted } from './bookText';
import type { Doubt } from './doubtKind';
import type { StatblockName } from '../read/bookSearch';
import type { FieldRegions } from './fieldRegions';
import type { OfferedPart } from '../textReader/teach/boxes/boxTypes';

/** What the reading of a scanned book hands on: plain data, so it can be kept and compared as it is. */

/** A statblock's values by the key its note stores them under. */
export type StatblockFields = Readonly<Record<string, FieldValue>>;

export interface ReadStatblock {
  readonly id: string;
  /** The draft's statblock it was read of, in the frame that one has: only where the reading was told which it keeps (`StepTeaching.held`), or read one box. */
  readonly of?: string;
  /** Zero-based page of its printed box. */
  readonly page: number;
  /** The printed box in page points. */
  readonly rect: Rect;
  /** The frame it runs on in on the same page, in page points, where it has one. */
  readonly continuation?: Rect;
  /** Where it goes on beyond its box and frame (on later pages, or a further frame on its page), in reading order: only a statblock boxed in parts by hand has them. */
  readonly furtherParts?: readonly { readonly page: number; readonly rect: Rect }[];
  /** Where the reader takes it to go on, or to begin, outside the box the user drew: no part of it until they add it. */
  readonly offers?: readonly OfferedPart[];
  readonly fields: StatblockFields;
  /** Its values as they are read without what the user said of the Book's words since `StepTeaching.through`; only where they said something since. */
  readonly before?: StatblockFields;
  /** What the reader is not sure of, each on the values it is about; none when every check passed. */
  readonly doubts: readonly Doubt[];
  /** The template its values are keyed for where it is not the book's: a kind of statblock the book prints beside its main one. */
  readonly templateId?: string;
  /** Where each value was read on the page; none in a reading made before they were kept. */
  readonly regions?: FieldRegions;
  /** The same on its further pages, by zero-based page; none for a statblock on one page. */
  readonly regionsBeyond?: Readonly<Record<number, FieldRegions>>;
  /** The printed value each of the token's numbers was read from, by the number's key (`ownSchema/tokenFields`); none where the Book is read into a vault's template. */
  readonly tokenSources?: Readonly<Record<string, string>>;
  /** The kind of statblock it was read as, which the book sets alike: one answer about a field holds for every statblock of its kind. None from a reader that tells no kinds. */
  readonly kind?: string;
}

/** The statblocks keyed for the book's template: what the book's template is fitted to and made from. */
export function ofBookTemplate<T extends Pick<ReadStatblock, 'templateId'>>(statblocks: readonly T[]): T[] {
  return statblocks.filter((statblock) => statblock.templateId === undefined);
}

/** The statblock's name as it reads, or `null` where none was read. */
export function statblockName(statblock: Pick<ReadStatblock, 'fields'>): string | null {
  const name = statblock.fields.name;
  return typeof name === 'string' && name.trim() ? asPrinted(name).trim() : null;
}

/** The statblocks with a name, as Read finds and lists them, in their order. */
export function statblockNames(statblocks: readonly Pick<ReadStatblock, 'id' | 'page' | 'fields'>[]): StatblockName[] {
  return statblocks.flatMap(({ id, page, fields }) => {
    const name = statblockName({ fields });
    return name === null ? [] : [{ id, page, name }];
  });
}
