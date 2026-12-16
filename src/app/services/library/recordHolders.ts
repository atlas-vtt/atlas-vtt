import type { Asset, EncounterTokenRef, GroupTokenRef } from '../AssetService';
import { collectionFolderPath } from '../assetPaths';
import { mapStrings } from '../../utils/mapStrings';
import { baseName, parentPath } from '../../utils/pathUtils';
import type { RecordReading } from './libraryReader';
import { recordFileIn } from './libraryPaths';
import { hashText } from '../../utils/hashing';

/** How the files holding one record id are taken in. */
export interface HolderResolution {
  /** The file the record lives in. */
  winner: RecordReading;
  /** Other versions of the same record (a conflict copy, a move on one device and an edit on another): left alone. */
  duplicates: RecordReading[];
  /** Files a copied collection folder brought: each is a record of its own. */
  copies: RecordReading[];
}

/** Whether the file was written for the collection whose folder holds it; a copied folder's files were not. */
export const atHome = (reading: Pick<RecordReading, 'record' | 'writtenFor'>): boolean => reading.writtenFor === null || reading.writtenFor === reading.record.collection;

/** Whether the file is named as Atlas names a record's file, which copies a sync tool makes on a conflict never are. */
export const hasRecordName = (reading: RecordReading): boolean => baseName(reading.path) === `${reading.record.id}.json`;

/**
 * Decides which file holds a record when several carry its id, from the
 * holders' content and place alone, so every device decides the same. Files
 * written for the folder they lie in are versions of the record (a conflict
 * copy, or a move on one device racing an edit on another): one named for the
 * record wins, then the newest edit, then the first path; the vault check then
 * follows its art or map if that moved. Files written for another collection's
 * folder came with a copied folder and become records of their own; when no
 * file is at home, they are the record moved and the first of them holds it.
 */
export function resolveHolders(readings: readonly RecordReading[]): HolderResolution {
  const home = readings.filter(atHome);
  const [winner] = [...(home.length > 0 ? home : readings)].sort((a, b) =>
    Number(hasRecordName(b)) - Number(hasRecordName(a))
    || b.record.modifiedAt - a.record.modifiedAt
    || a.path.localeCompare(b.path));
  const others = readings.filter((reading) => reading !== winner);
  const isCopy = (reading: RecordReading): boolean =>
    (home.length > 0 ? !atHome(reading) : true) && parentPath(reading.path) !== parentPath(winner!.path);
  return { winner: winner!, duplicates: others.filter((reading) => !isCopy(reading)), copies: others.filter(isCopy) };
}

/**
 * The record as it belongs where its file lies: paths into the folder of the
 * collection it was written for point into its own folder instead, as for a
 * collection folder copied or renamed outside Atlas.
 */
export function placedRecord(reading: Pick<RecordReading, 'record' | 'writtenFor'>): Asset {
  const { record, writtenFor } = reading;
  if (writtenFor === null || writtenFor === record.collection) return record;
  const from = `${collectionFolderPath(writtenFor)}/`;
  const to = `${collectionFolderPath(record.collection)}/`;
  return mapStrings(record, (text) => (text.startsWith(from) ? to + text.slice(from.length) : text));
}

type FollowedRef = GroupTokenRef & Pick<EncounterTokenRef, 'state'>;

function followRef<T extends FollowedRef>(ref: T, copyOf: (id: string) => string | undefined): T {
  // A damaged group may hold an entry that is no reference.
  if (typeof ref !== 'object' || ref === null) return ref;
  const id = copyOf(ref.id);
  const assetId = ref.state?.assetId === undefined ? undefined : copyOf(ref.state.assetId);
  if (id === undefined && assetId === undefined) return ref;
  return { ...ref, ...(id !== undefined && { id }), ...(assetId !== undefined && ref.state && { state: { ...ref.state, assetId } }) };
}

/**
 * A copied record whose references to records copied along with it name their
 * copies: a group's tokens, in its list, its payload and the token state saved
 * with each. `copyOf` gives the copy of a record that came in the same copied
 * folder, written for the same collection, and nothing for any other record,
 * whose reference stays.
 */
export function followCopiedSiblings(record: Asset, copyOf: (id: string) => string | undefined): Asset {
  if (record.type !== 'encounter' && record.type !== 'player') return record;
  const follow = <T extends FollowedRef>(list: T[] | undefined): T[] | undefined => (Array.isArray(list) ? list.map((ref) => followRef(ref, copyOf)) : undefined);
  const tokens = follow(record.data?.tokens);
  return { ...record, tokens: follow(record.tokens) ?? record.tokens, ...(tokens && { data: { ...record.data, tokens } }) };
}

/**
 * A copied record under the id it gets as a copy. Its file is named for that id beside the copied file, as a
 * token's record file always is, so a copy and the record it was copied from never share a file: two devices
 * that judge one file differently (a copy here, the record moved where its original was deleted) write two files.
 */
export function asCopy(record: Asset, id: string, path: string): Asset {
  return { ...record, id, ...(record.filePath === path && { filePath: `${parentPath(path)}/${id}.json` }) };
}

/** The id a copy of record `id` gets: worked out from where the copy lies, so every device gives it the same. */
export const copyId = (id: string, path: string): string => `${id}-copy-${hashText(path)}`;

/** The record a copy's id was made from. */
export const originalOfCopy = (id: string): string => id.replace(/-copy-[a-z0-9]+$/, '');

/** The token a check took in as the copy of token `id` from its record file in `collection`'s folder, while that collection holds it. */
export function copiedTokenIn(assets: Readonly<Record<string, Asset>>, collection: string, id: string): string | undefined {
  const copied = copyId(id, recordFileIn(collection, 'token', id));
  const token = assets[copied];
  return token?.type === 'token' && token.collection === collection ? copied : undefined;
}
