/**
 * `characters.json` in a campaign's folder: the values the campaign keeps of its player
 * characters, beside `campaign.json` so a sync conflict over values never costs the campaign
 * itself. `{ format, campaignId, characters: { <library token id>: { resources: { <key>:
 * { current, max, maxByHand?, reading } }, readings?: { <key>: { <reading>: { current, max,
 * maxByHand? } } } } } }`: of a resource's values, one for each reading, `resources` holds the one
 * an Atlas before 0.25 plays by (`OlderReading`), which knows no other and names none; `readings`
 * holds the rest. Fields Atlas does not know are kept.
 */

import type { RecordLayout, StoredRecord } from '../../services/recordFiles/recordLayout';
import { campaignFileLayout } from '../campaignFileLayout';
import { heldOf, isReading, nameIn, readHeldValue, readOtherReadings } from '../../resources/otherReadings';
import type { Reading } from '../../resources/resourceTypes';
import { isRecord } from '../../utils/guards';
import { partyKey, readPartyKey, type PartyValue, type PartyValues } from './partyKeys';

export const CHARACTERS_FILE = 'characters.json';
/** The format this Atlas writes; a file of a later one is read and never written. */
export const CHARACTERS_FORMAT = 1;

/** What one file holds at most: characters, values per character, characters in a key or id. */
const MAX_CHARACTERS = 500;
const MAX_VALUES = 200;
const MAX_KEY = 200;

/** A characters file as stored, with its `campaignId` as the record's id. */
export type StoredCharacters = StoredRecord;

/** The values to write: by party key, a value or undefined to remove it. */
export type PartyChanges = ReadonlyMap<string, PartyValue | undefined>;

const FILE = campaignFileLayout({ file: CHARACTERS_FILE, format: CHARACTERS_FORMAT, kind: 'campaign characters' });

/** Whether `path` is a characters file: `characters.json` directly in a campaign's folder. */
export const isCharactersPath = FILE.isPath;

/** The characters file of the campaign whose folder is `folder`. */
export const charactersPathIn = FILE.pathIn;

/**
 * A characters file lies in its campaign's folder and is never named after anything: it is
 * created there (`RecordFiles.createAt`), follows the folder when it is renamed and goes with it.
 */
export const CHARACTERS_LAYOUT: RecordLayout<StoredCharacters> = FILE.layout;

/** Whether this Atlas may write the file: one of a later format is only read. */
export const isWritable: (stored: StoredCharacters) => boolean = FILE.isWritable;

/**
 * By which reading an Atlas before 0.25 reads the one value it knows of a character's resource, which it keeps in
 * `resources` without naming it: the campaign's system's, or the character's collection's where the system does not
 * track it. Undefined while the library, which tells the collection, does not know the character.
 */
export type OlderReading = (characterId: string, resourceKey: string) => Reading | undefined;

/** The characters of a file that can be read, by id. */
const charactersIn = (stored: StoredCharacters): [string, Record<string, unknown>][] =>
  Object.entries(isRecord(stored.characters) ? stored.characters : {}).slice(0, MAX_CHARACTERS)
    .filter((entry): entry is [string, Record<string, unknown>] => isKey(entry[0]) && isRecord(entry[1]));

const isKey = (key: string): boolean => key !== '' && key.length <= MAX_KEY;

/** The values a characters file holds, as party values of its campaign; what cannot be read, or was never named, is left out. */
export function partyValuesOf(stored: StoredCharacters): PartyValues {
  const values: Record<string, PartyValue> = {};
  for (const [characterId, { resources, readings }] of charactersIn(stored)) {
    const put = (resourceKey: string, reading: Reading, value: PartyValue): void => {
      values[partyKey({ campaignId: stored.id, characterId, resourceKey, reading })] = value;
    };
    for (const [key, held] of Object.entries(readOtherReadings(readings) ?? {}).slice(0, MAX_VALUES)) {
      for (const [reading, value] of Object.entries(held)) if (value && isKey(key)) put(key, reading as Reading, value);
    }
    // Last: where both places name a reading, an older Atlas wrote this one since
    for (const [key, raw] of Object.entries(isRecord(resources) ? resources : {}).slice(0, MAX_VALUES)) {
      const value = readHeldValue(raw);
      if (value && isKey(key) && isRecord(raw) && isReading(raw.reading)) put(key, raw.reading, value);
    }
  }
  return values;
}

/**
 * The file with a reading named for every value an older Atlas left without one, which it keeps from then on whatever
 * becomes of the campaign's system. The same object where every value has its name, or none can be told yet.
 */
export function withReadingsNamed(stored: StoredCharacters, olderReading: OlderReading): StoredCharacters {
  if (!isWritable(stored)) return stored;
  const characters = charactersIn(stored).flatMap(([characterId, entry]): [string, object][] => {
    const named = Object.entries(isRecord(entry.resources) ? entry.resources : {}).flatMap(([key, raw]): [string, object][] => {
      const reading = isRecord(raw) && readHeldValue(raw) && !isReading(raw.reading) ? olderReading(characterId, key) : undefined;
      return reading ? [[key, { ...(raw as object), reading }]] : [];
    });
    return named.length > 0 ? [[characterId, { ...entry, resources: { ...(entry.resources as object), ...Object.fromEntries(named) } }]] : [];
  });
  return characters.length > 0 ? { ...stored, characters: { ...(stored.characters as object), ...Object.fromEntries(characters) } } : stored;
}

/** The readings the values of `resources` have in a file, as `withReadingsNamed` asks for them. */
export const readingsNamedIn = ({ characters }: StoredCharacters): OlderReading => (characterId, resourceKey) => {
  const entry = isRecord(characters) ? characters[characterId] : undefined;
  const raw = isRecord(entry) && isRecord(entry.resources) ? entry.resources[resourceKey] : undefined;
  return isRecord(raw) && isReading(raw.reading) ? raw.reading : undefined;
};

/** An empty characters file for a campaign. */
export const emptyCharacters = (campaignId: string): StoredCharacters => ({ id: campaignId, campaignId, characters: {} });

/** `record` with `key` set to `value`, or without it. */
function withKey(record: unknown, key: string, value: unknown): Record<string, unknown> {
  const { [key]: _before, ...others } = isRecord(record) ? record : {};
  return value === undefined ? others : { ...others, [key]: value };
}

/**
 * A character's entry with its value of one resource by `reading` set, or gone. The one by `older` lies in
 * `resources`, where every Atlas looks, the others in `readings` beside it. A value there whose reading nobody can
 * tell yet stays as it is.
 */
function withValue(entry: Record<string, unknown>, resourceKey: string, reading: Reading, value: PartyValue | undefined, older: Reading | undefined): Record<string, unknown> {
  const { resources, readings, ...others } = entry;
  const kept = isRecord(resources) ? resources[resourceKey] : undefined;
  const { reading: keptReading, ...keptValue } = isRecord(kept) ? kept : {};
  const keptBy = isReading(keptReading) ? keptReading : older;
  const isKept = readHeldValue(keptValue) !== null;
  const held = withKey({
    ...(isRecord(readings) && isRecord(readings[resourceKey]) && readings[resourceKey]),
    ...(keptBy && isKept && { [keptBy]: keptValue }),
  }, reading, value && heldOf(value));
  if (!keptBy && isKept) return { ...others, resources, readings: withKey(readings, resourceKey, held) };
  const first = nameIn(held, older ?? keptBy ?? reading);
  const { [first]: open, ...beside } = held;
  const nextReadings = withKey(readings, resourceKey, Object.keys(beside).length > 0 ? beside : undefined);
  return {
    ...others,
    resources: withKey(resources, resourceKey, isRecord(open) ? { ...open, reading: first } : undefined),
    ...(Object.keys(nextReadings).length > 0 && { readings: nextReadings }),
  };
}

/**
 * The file as stored with `changes` made value by value: every other value and field stays, so
 * another device's values survive; a file of a later format is returned as it is.
 */
export function withPartyChanges(stored: StoredCharacters, changes: PartyChanges, olderReading: OlderReading): StoredCharacters {
  if (!isWritable(stored)) return stored;
  const characters: Record<string, unknown> = isRecord(stored.characters) ? { ...stored.characters } : {};
  for (const [key, value] of changes) {
    const parts = readPartyKey(key);
    if (parts?.campaignId !== stored.id) continue;
    const { characterId, resourceKey, reading } = parts;
    const entry = characters[characterId];
    characters[characterId] = withValue(isRecord(entry) ? entry : {}, resourceKey, reading, value, olderReading(characterId, resourceKey));
  }
  return { ...stored, characters };
}
