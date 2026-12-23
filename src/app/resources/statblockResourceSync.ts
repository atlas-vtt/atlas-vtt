import { statblockResourceValue } from './statblockResourceValues';
import { holdsValue, startingValue, withCurrent } from './resourceValues';
import { parseResourceValue, resolveField } from './resourceFields';
import { readingParts } from './otherReadings';
import type { HeldValue, Reading, ReadingValues, ResourceDefinition, ResourceHolder, ResourceValue } from './resourceTypes';
import { NO_MEANINGS, type FieldMeanings } from '../statblocks/resolve/fieldMeanings';

/** A statblock's fields with the meanings of its template, as the resolver gives them. */
export interface StatblockFields {
  fields: Readonly<Record<string, unknown>>;
  meanings?: FieldMeanings;
  /** Fields the statblock holds empty though its record lacks them (`StatblockRecord.emptyFields`). */
  emptyFields?: readonly string[];
}

/** All a statblock is read by for a resource. */
type StatblockResource = Pick<ResourceDefinition, 'key' | 'field' | 'direction'>;

/**
 * Whether the statblock says the creature has none of a resource: its field is there but
 * empty, or holds a quantity too small to show (0 hit points). An absent field, or text that is
 * no quantity yet, says nothing: a read without a base statblock or a value being typed.
 */
function statesNone(record: Readonly<Record<string, unknown>>, definition: StatblockResource, meanings: FieldMeanings): boolean {
  const value = resolveField(record, definition.field, meanings);
  if (value === undefined) return false;
  if (value === null || (typeof value === 'string' && value.trim() === '')) return true;
  const parsed = parseResourceValue(value, definition.direction === 'fills');
  return parsed !== null && !holdsValue(definition, parsed);
}

/** The record with the fields the statblock holds empty though the record lacks them, as `null`. */
function statedRecord(record: Readonly<Record<string, unknown>>, emptyFields: readonly string[]): Readonly<Record<string, unknown>> {
  return emptyFields.length > 0 ? { ...Object.fromEntries(emptyFields.map((key) => [key, null])), ...record } : record;
}

/** How a held value takes the maximum its statblock now gives. */
type TakeMax = (definition: StatblockResource, held: ResourceValue, fromStatblock: ResourceValue) => ResourceValue;

/** The current value is kept, within the new maximum. */
const keepCurrent: TakeMax = (_definition, held, fromStatblock) => withCurrent(fromStatblock, held.current);

/**
 * A held value of a resource that now reads another field: where it starts (full when draining,
 * empty when filling) it starts again from the new field, any other keeps its current value.
 */
export const restartAtStart: TakeMax = (definition, held, fromStatblock) =>
  held.current === startingValue(definition, held.max).current ? fromStatblock : keepCurrent(definition, held, fromStatblock);

/**
 * A linked token's resources after its statblock changed: each defined
 * resource takes the statblock's maximum unless it was set by hand; the
 * current value is kept and clamped (`takeMax`). A resource new to the token
 * starts fresh, and one whose field the statblock empties leaves the token.
 */
export function syncedResources(
  token: ResourceHolder,
  record: Readonly<Record<string, unknown>>,
  definitions: readonly StatblockResource[],
  meanings: FieldMeanings = NO_MEANINGS,
  emptyFields: readonly string[] = [],
  takeMax: TakeMax = keepCurrent,
): Record<string, ResourceValue> {
  const next: Record<string, ResourceValue> = { ...token.resources };
  const stated = statedRecord(record, emptyFields);
  for (const definition of definitions) {
    if (token.overriddenMax?.includes(definition.key)) continue;
    const fromStatblock = statblockResourceValue(record, definition, meanings);
    if (!fromStatblock) {
      if (statesNone(stated, definition, meanings)) delete next[definition.key];
      continue;
    }
    const current = next[definition.key];
    next[definition.key] = current ? takeMax(definition, current, fromStatblock) : fromStatblock;
  }
  return next;
}

/** What the token holds by the readings that do not apply now, after its statblock changed: each takes the maximum of its own field, as `syncedResources` does. */
export function syncedReadings(
  token: ResourceHolder,
  record: Readonly<Record<string, unknown>>,
  meanings: FieldMeanings = NO_MEANINGS,
  emptyFields: readonly string[] = [],
): Record<string, ReadingValues> | undefined {
  const readings = Object.entries(token.otherReadings ?? {}).flatMap(([key, values]): [string, ReadingValues][] => {
    const synced = Object.entries<HeldValue | undefined>(values).flatMap(([reading, held]): [string, HeldValue][] => {
      if (!held) return [];
      const parts = readingParts(reading as Reading);
      if (held.maxByHand || !parts) return [[reading, held]];
      const value = syncedResources({ resources: { [key]: held } }, record, [{ key, ...parts }], meanings, emptyFields)[key];
      return value ? [[reading, value]] : [];
    });
    return synced.length > 0 ? [[key, Object.fromEntries(synced)]] : [];
  });
  return readings.length > 0 ? Object.fromEntries(readings) : undefined;
}
