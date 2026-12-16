import type { Asset } from '../AssetService';
import type { RecordReading } from './libraryReader';
import { atHome, copiedTokenIn, copyId, followCopiedSiblings, hasRecordName, placedRecord } from './recordHolders';

/** The record files of one merge that hold an id, as `resolveHolders` divided them. */
interface ResolvedHolders {
  id: string;
  copies: readonly RecordReading[];
}

const siblingKey = (reading: RecordReading, id: string): string => `${reading.record.collection}\n${reading.writtenFor}\n${id}`;

/**
 * How the records of a copied collection folder come in: each as it belongs where its file lies
 * (`placedRecord`), and every reference to a record that came along in the same folder, written for
 * the same collection, naming that record's copy. Known from the files alone: a sibling read now, or a
 * token whose copy an earlier check took in under the id its file gave it. A reference to a record that
 * was not copied along stays. A record whose sibling is a copy that has not stood long enough waits for
 * it (null), so the reference is decided once the sibling is decided, in whatever order the files
 * arrive or settle, the same on every device.
 */
export function placedWithCopiedSiblings(
  resolved: readonly ResolvedHolders[],
  settled: ReadonlySet<RecordReading>,
  assets: Readonly<Record<string, Asset>>,
): (reading: RecordReading) => Asset | null {
  const siblings = new Map<string, RecordReading>();
  // A record doubled inside the copied folder (a sync tool's conflict copy): references follow the file named for it.
  const ordered = resolved.flatMap(({ id, copies }) => copies.map((reading) => ({ id, reading })))
    .sort((a, b) => Number(hasRecordName(b.reading)) - Number(hasRecordName(a.reading)) || a.reading.path.localeCompare(b.reading.path));
  for (const { id, reading } of ordered) if (!siblings.has(siblingKey(reading, id))) siblings.set(siblingKey(reading, id), reading);

  return (reading) => {
    const placed = placedRecord(reading);
    if (atHome(reading)) return placed;
    let waits = false;
    const followed = followCopiedSiblings(placed, (id) => {
      const sibling = siblings.get(siblingKey(reading, id));
      if (!sibling) return copiedTokenIn(assets, reading.record.collection, id);
      if (!settled.has(sibling)) waits = true;
      return copyId(id, sibling.path);
    });
    return waits ? null : followed;
  };
}
